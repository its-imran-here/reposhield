import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { CleanError } from "@/lib/github/errors";

/**
 * Machine tokens and CLI event ingestion.
 *
 * A machine token is shown to the admin exactly once, at creation. Only its
 * SHA-256 hash is stored, so a database leak does not hand out usable tokens.
 * Events are metadata only: unknown fields are rejected outright, which keeps
 * code or snippets from ever being uploaded through this path.
 */

export const MACHINE_TOKEN_PREFIX = "rs_mach_";
export const CLI_EVENT_TYPES = ["scan", "block", "finding", "pass"] as const;
export type CliEventType = (typeof CLI_EVENT_TYPES)[number];
export const CLI_EVENT_COMMANDS = ["scan", "pull", "pre-push", "pre-commit", "push", "commit"] as const;
export type CliEventCommand = (typeof CLI_EVENT_COMMANDS)[number];

const MAX_EVENTS_PER_BATCH = 100;
const MAX_LABEL_LENGTH = 120;
const MAX_FIELD_LENGTH = 300;
const MAX_EVENT_ID_LENGTH = 64;
const MAX_CLI_VERSION_LENGTH = 64;
const MAX_LINE = 10_000_000;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const EVENT_ID = /^[A-Za-z0-9._:-]+$/;
const FILE_HASH = /^[a-fA-F0-9]{8,128}$/;

/** Fields safe to return to an admin. Never includes tokenHash. */
export const machineSelect = {
  id: true,
  label: true,
  hostname: true,
  userLabel: true,
  lastSeenAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface MachineSummary {
  id: string;
  label: string;
  hostname: string | null;
  userLabel: string | null;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function generateMachineToken(): string {
  return MACHINE_TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashMachineToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(record: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw new CleanError(`Unexpected field "${key}" in ${what}.`);
  }
}

/** A required short label: trimmed, length-capped, no control characters. */
function requiredLabel(value: unknown, field: string): string {
  if (typeof value !== "string") throw new CleanError(`"${field}" is required.`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LABEL_LENGTH || CONTROL_CHARS.test(trimmed)) {
    throw new CleanError(`"${field}" must be 1-${MAX_LABEL_LENGTH} characters.`);
  }
  return trimmed;
}

/** An optional capped string; absent or null becomes null. */
function optionalString(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new CleanError(`"${field}" must be a string.`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || CONTROL_CHARS.test(trimmed)) {
    throw new CleanError(`"${field}" must be 1-${maxLength} characters.`);
  }
  return trimmed;
}

export interface CreateMachineInput {
  label: string;
  hostname: string | null;
  userLabel: string | null;
}

export function parseCreateMachineInput(body: unknown): CreateMachineInput {
  if (!isRecord(body)) throw new CleanError("Invalid request.");
  rejectUnknownKeys(body, ["label", "hostname", "userLabel"], "machine");
  return {
    label: requiredLabel(body.label, "label"),
    hostname: optionalString(body.hostname, "hostname", MAX_LABEL_LENGTH),
    userLabel: optionalString(body.userLabel, "userLabel", MAX_LABEL_LENGTH),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return isRecord(error) && error.code === "P2002";
}

/** Create a machine and return its token. This is the only time it is visible. */
export async function createMachine(
  db: PrismaClient,
  body: unknown,
): Promise<{ machine: MachineSummary; token: string }> {
  const input = parseCreateMachineInput(body);
  // A hash collision is practically impossible; retry a few times anyway so a
  // freak collision never surfaces as a failed creation.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = generateMachineToken();
    try {
      const machine = await db.machine.create({
        data: { ...input, tokenHash: hashMachineToken(token) },
        select: machineSelect,
      });
      return { machine, token };
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 2) throw error;
    }
  }
  throw new CleanError("Could not create the machine.", 500);
}

/**
 * Resolve the bearer token on a CLI request to its machine.
 * Returns null for a missing, malformed, unknown, or revoked token alike, so
 * the response never reveals which of those it was.
 */
export async function authenticateMachine(req: Request, db: PrismaClient): Promise<MachineSummary | null> {
  const header = req.headers.get("authorization");
  const match = header ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  const token = match?.[1];
  if (!token || !token.startsWith(MACHINE_TOKEN_PREFIX) || token.length > 128) return null;
  const machine = await db.machine.findUnique({
    where: { tokenHash: hashMachineToken(token) },
    select: machineSelect,
  });
  if (!machine || machine.revokedAt) return null;
  return machine;
}

export interface CliEventInput {
  eventId: string;
  type: CliEventType;
  command: CliEventCommand | null;
  repo: string | null;
  rule: string | null;
  path: string | null;
  line: number | null;
  fileHash: string | null;
  cliVersion: string | null;
}

export interface IngestPayload {
  hostname: string | null;
  userLabel: string | null;
  events: CliEventInput[];
}

function parseEvent(value: unknown, fallbackCliVersion: string | null): CliEventInput {
  if (!isRecord(value)) throw new CleanError("Each event must be an object.");
  rejectUnknownKeys(
    value,
    ["eventId", "type", "command", "repo", "rule", "path", "line", "fileHash", "cliVersion"],
    "event",
  );
  const eventId = value.eventId;
  if (
    typeof eventId !== "string" ||
    eventId.length === 0 ||
    eventId.length > MAX_EVENT_ID_LENGTH ||
    !EVENT_ID.test(eventId)
  ) {
    throw new CleanError(`"eventId" must be 1-${MAX_EVENT_ID_LENGTH} characters of letters, digits, ".", "_", ":" or "-".`);
  }
  if (typeof value.type !== "string" || !(CLI_EVENT_TYPES as readonly string[]).includes(value.type)) {
    throw new CleanError(`"type" must be one of: ${CLI_EVENT_TYPES.join(", ")}.`);
  }
  let command: CliEventCommand | null = null;
  if (value.command !== undefined && value.command !== null) {
    if (typeof value.command !== "string" || !(CLI_EVENT_COMMANDS as readonly string[]).includes(value.command)) {
      throw new CleanError(`"command" must be one of: ${CLI_EVENT_COMMANDS.join(", ")}.`);
    }
    command = value.command as CliEventCommand;
  }
  let line: number | null = null;
  if (value.line !== undefined && value.line !== null) {
    if (typeof value.line !== "number" || !Number.isInteger(value.line) || value.line < 1 || value.line > MAX_LINE) {
      throw new CleanError(`"line" must be an integer between 1 and ${MAX_LINE}.`);
    }
    line = value.line;
  }
  let fileHash: string | null = null;
  if (value.fileHash !== undefined && value.fileHash !== null) {
    if (typeof value.fileHash !== "string" || !FILE_HASH.test(value.fileHash)) {
      throw new CleanError('"fileHash" must be 8-128 hexadecimal characters.');
    }
    fileHash = value.fileHash.toLowerCase();
  }
  return {
    eventId,
    type: value.type as CliEventType,
    command,
    repo: optionalString(value.repo, "repo", MAX_FIELD_LENGTH),
    rule: optionalString(value.rule, "rule", MAX_FIELD_LENGTH),
    path: optionalString(value.path, "path", MAX_FIELD_LENGTH),
    line,
    fileHash,
    cliVersion: optionalString(value.cliVersion, "cliVersion", MAX_CLI_VERSION_LENGTH) ?? fallbackCliVersion,
  };
}

export function parseIngestPayload(body: unknown): IngestPayload {
  if (!isRecord(body)) throw new CleanError("Invalid request.");
  rejectUnknownKeys(body, ["hostname", "userLabel", "cliVersion", "events"], "request");
  const fallbackCliVersion = optionalString(body.cliVersion, "cliVersion", MAX_CLI_VERSION_LENGTH);
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_EVENTS_PER_BATCH) {
    throw new CleanError(`"events" must be an array of 1-${MAX_EVENTS_PER_BATCH} events.`);
  }
  return {
    hostname: optionalString(body.hostname, "hostname", MAX_LABEL_LENGTH),
    userLabel: optionalString(body.userLabel, "userLabel", MAX_LABEL_LENGTH),
    events: body.events.map((event) => parseEvent(event, fallbackCliVersion)),
  };
}

/**
 * Store a batch of events for an authenticated machine. Retries are safe:
 * eventId is unique, so already-seen events are counted as duplicates rather
 * than stored twice.
 */
export async function ingestEvents(
  db: PrismaClient,
  machine: MachineSummary,
  body: unknown,
): Promise<{ accepted: number; duplicates: number }> {
  const payload = parseIngestPayload(body);
  const seen = new Set<string>();
  const unique = payload.events.filter((event) => {
    if (seen.has(event.eventId)) return false;
    seen.add(event.eventId);
    return true;
  });
  const result = await db.cliEvent.createMany({
    data: unique.map((event) => ({ ...event, machineId: machine.id })),
    skipDuplicates: true,
  });
  const accepted = result.count;
  await db.machine.update({
    where: { id: machine.id },
    data: {
      lastSeenAt: new Date(),
      ...(payload.hostname ? { hostname: payload.hostname } : {}),
      ...(payload.userLabel ? { userLabel: payload.userLabel } : {}),
    },
  });
  return { accepted, duplicates: payload.events.length - accepted };
}

export interface MachineListEntry extends MachineSummary {
  eventCount: number;
  cliVersion: string | null;
  lastEvents: Array<{
    type: string;
    command: string | null;
    repo: string | null;
    rule: string | null;
    cliVersion: string | null;
    createdAt: Date;
  }>;
}

/** Machines for the admin view, with event counts and a recent-events summary. */
export async function listMachines(db: PrismaClient): Promise<MachineListEntry[]> {
  const machines = await db.machine.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      ...machineSelect,
      _count: { select: { events: true } },
      events: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { type: true, command: true, repo: true, rule: true, cliVersion: true, createdAt: true },
      },
    },
  });
  return machines.map(({ _count, events, ...machine }) => ({
    ...machine,
    eventCount: _count.events,
    cliVersion: events.find((event) => event.cliVersion)?.cliVersion ?? null,
    lastEvents: events,
  }));
}

/** Revoke a machine token. Idempotent for an already-revoked machine. */
export async function revokeMachine(db: PrismaClient, id: string): Promise<MachineSummary> {
  if (!id || id.length > 64 || CONTROL_CHARS.test(id)) throw new CleanError("Machine not found.", 404);
  await db.machine.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  const machine = await db.machine.findUnique({ where: { id }, select: machineSelect });
  if (!machine) throw new CleanError("Machine not found.", 404);
  return machine;
}

export interface CliEventListEntry {
  id: string;
  type: string;
  command: string | null;
  repo: string | null;
  rule: string | null;
  path: string | null;
  line: number | null;
  fileHash: string | null;
  cliVersion: string | null;
  createdAt: Date;
  machine: { id: string; label: string; hostname: string | null };
}

export interface CliEventPage {
  events: CliEventListEntry[];
  total: number;
  page: number;
  pageSize: number;
}

/** Cross-machine CLI events feed for the admin view, newest first. */
export async function listCliEvents(
  db: PrismaClient,
  options: { type?: string | null; page?: number; pageSize?: number } = {},
): Promise<CliEventPage> {
  const type = options.type && (CLI_EVENT_TYPES as readonly string[]).includes(options.type) ? options.type : null;
  const page = Math.min(10_000, Math.max(1, Math.floor(options.page ?? 1) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 25) || 25));
  const where = type ? { type } : {};
  const [total, events] = await Promise.all([
    db.cliEvent.count({ where }),
    db.cliEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, type: true, command: true, repo: true, rule: true, path: true,
        line: true, fileHash: true, cliVersion: true, createdAt: true,
        machine: { select: { id: true, label: true, hostname: true } },
      },
    }),
  ]);
  return { events, total, page, pageSize };
}

export interface MachinesOverview {
  reporting: number;
  enrolled: number;
  quiet: number;
  revoked: number;
  events7d: number;
  passed7d: number;
  scans7d: number;
  findings7d: number;
  blocked7d: number;
  reinfections7d: number;
  latestReinfection: { repo: string; detectedAt: Date; cleanedAt: Date | null } | null;
  refreshedAt: string;
}

const REPORTING_WINDOW_MS = 24 * 60 * 60 * 1000;

/** KPI totals + latest reinfection signal for the Machines tab. */
export async function machinesOverview(
  db: PrismaClient,
  machines: MachineListEntry[],
  now = new Date(),
): Promise<MachinesOverview> {
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [byType, reinfectionRows] = await Promise.all([
    db.cliEvent.groupBy({ by: ["type"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    db.activity.findMany({
      where: { action: "reinfection_detected", createdAt: { gte: since }, target: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { target: true, createdAt: true },
    }),
  ]);
  const countOf = (type: string) => byType.find((row) => row.type === type)?._count._all ?? 0;
  const events7d = byType.reduce((sum, row) => sum + row._count._all, 0);
  const revoked = machines.filter((machine) => machine.revokedAt).length;
  const active = machines.filter((machine) => !machine.revokedAt);
  const reporting = active.filter(
    (machine) => machine.lastSeenAt && now.getTime() - machine.lastSeenAt.getTime() <= REPORTING_WINDOW_MS,
  ).length;
  const reinfectedRepos = new Set(reinfectionRows.map((row) => row.target).filter(Boolean));
  let latestReinfection: MachinesOverview["latestReinfection"] = null;
  const latest = reinfectionRows[0];
  if (latest?.target) {
    const cleaned = await db.remediation.findFirst({
      where: { fullName: latest.target, mode: "commit", createdAt: { lte: latest.createdAt } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    latestReinfection = {
      repo: latest.target,
      detectedAt: latest.createdAt,
      cleanedAt: cleaned?.createdAt ?? null,
    };
  }
  return {
    reporting,
    enrolled: active.length,
    quiet: active.length - reporting,
    revoked,
    events7d,
    passed7d: countOf("pass"),
    scans7d: countOf("scan"),
    findings7d: countOf("finding"),
    blocked7d: countOf("block"),
    reinfections7d: reinfectedRepos.size,
    latestReinfection,
    refreshedAt: now.toISOString(),
  };
}
