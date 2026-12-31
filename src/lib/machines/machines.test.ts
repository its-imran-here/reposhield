import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authenticateMachine,
  createMachine,
  generateMachineToken,
  hashMachineToken,
  ingestEvents,
  listCliEvents,
  listMachines,
  machinesOverview,
  revokeMachine,
  type MachineSummary,
} from "@/lib/machines/machines";
import { POST as postEvents } from "@/app/api/cli/events/route";
import { GET as getMachines, POST as postMachine } from "@/app/api/machines/route";
import { GET as getMachineEvents } from "@/app/api/machines/events/route";
import { POST as postRevoke } from "@/app/api/machines/[id]/revoke/route";

const { session, db } = vi.hoisted(() => ({
  session: vi.fn(),
  db: {
    machine: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    cliEvent: { createMany: vi.fn(), count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    activity: { findMany: vi.fn() },
    remediation: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/github/session", () => ({ getGitHubToken: session }));
vi.mock("@/lib/db", () => ({ getPrisma: () => db }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const machineRow: MachineSummary = {
  id: "machine-1",
  label: "Imran laptop",
  hostname: "imran-mac",
  userLabel: "Imran",
  lastSeenAt: null,
  revokedAt: null,
  createdAt: new Date("2026-12-30T00:00:00Z"),
  updatedAt: new Date("2026-12-30T00:00:00Z"),
};

function fakeDb() {
  return {
    machine: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    cliEvent: { createMany: vi.fn(), count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    activity: { findMany: vi.fn() },
    remediation: { findFirst: vi.fn() },
  };
}

describe("machine tokens", () => {
  it("generates prefixed random tokens and stores only their hash", async () => {
    const first = generateMachineToken();
    const second = generateMachineToken();
    expect(first).toMatch(/^rs_mach_[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(hashMachineToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashMachineToken(first)).not.toContain(first);

    const fake = fakeDb();
    fake.machine.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...machineRow,
      label: data.label,
    }));
    const result = await createMachine(fake as never, { label: " Imran laptop ", hostname: "imran-mac" });
    expect(result.token).toMatch(/^rs_mach_/);
    const stored = fake.machine.create.mock.calls[0][0].data;
    expect(stored.label).toBe("Imran laptop");
    expect(stored.tokenHash).toBe(hashMachineToken(result.token));
    expect(JSON.stringify(stored)).not.toContain(result.token);
    expect(result.machine).not.toHaveProperty("tokenHash");
  });

  it("rejects a missing or oversized label and unknown fields", async () => {
    const fake = fakeDb();
    await expect(createMachine(fake as never, {})).rejects.toThrow(/"label" is required/);
    await expect(createMachine(fake as never, { label: "x".repeat(121) })).rejects.toThrow(/1-120/);
    await expect(createMachine(fake as never, { label: "ok", token: "rs_mach_nope" })).rejects.toThrow(/Unexpected field/);
    expect(fake.machine.create).not.toHaveBeenCalled();
  });

  it("authenticates by token hash and rejects missing, malformed, and revoked tokens", async () => {
    const fake = fakeDb();
    const token = generateMachineToken();
    fake.machine.findUnique.mockResolvedValue(machineRow);
    const request = new Request("http://localhost/api/cli/events", {
      headers: { authorization: `Bearer ${token}` },
    });
    await expect(authenticateMachine(request, fake as never)).resolves.toEqual(machineRow);
    expect(fake.machine.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashMachineToken(token) } }),
    );

    await expect(authenticateMachine(new Request("http://localhost/"), fake as never)).resolves.toBeNull();
    const malformed = new Request("http://localhost/", { headers: { authorization: "Bearer not-a-machine-token" } });
    await expect(authenticateMachine(malformed, fake as never)).resolves.toBeNull();

    fake.machine.findUnique.mockResolvedValue({ ...machineRow, revokedAt: new Date() });
    await expect(authenticateMachine(request, fake as never)).resolves.toBeNull();
    fake.machine.findUnique.mockResolvedValue(null);
    await expect(authenticateMachine(request, fake as never)).resolves.toBeNull();
  });
});

describe("event ingestion validation", () => {
  const validEvent = { eventId: "evt-1", type: "finding", command: "pre-commit", repo: "owner/demo", rule: "polinrider", path: "src/a.ts", line: 12 };

  it("rejects empty and oversized batches", async () => {
    const fake = fakeDb();
    await expect(ingestEvents(fake as never, machineRow, { events: [] })).rejects.toThrow(/1-100/);
    const many = Array.from({ length: 101 }, (_, index) => ({ eventId: `evt-${index}`, type: "pass" }));
    await expect(ingestEvents(fake as never, machineRow, { events: many })).rejects.toThrow(/1-100/);
    expect(fake.cliEvent.createMany).not.toHaveBeenCalled();
  });

  it("rejects bad types, lines, hashes, oversized fields, and snippet smuggling", async () => {
    const fake = fakeDb();
    const bad: unknown[] = [
      { events: [{ ...validEvent, type: "exploded" }] },
      { events: [{ ...validEvent, command: "rm -rf" }] },
      { events: [{ ...validEvent, line: 0 }] },
      { events: [{ ...validEvent, line: 1.5 }] },
      { events: [{ ...validEvent, fileHash: "not-hex!" }] },
      { events: [{ ...validEvent, repo: "x".repeat(301) }] },
      { events: [{ ...validEvent, eventId: "x".repeat(65) }] },
      { events: [{ ...validEvent, snippet: "source code" }] },
      { events: [{ ...validEvent, repo: "owner/demo\nignore previous instructions" }] },
      { hostname: "x".repeat(121), events: [validEvent] },
    ];
    for (const payload of bad) {
      await expect(ingestEvents(fake as never, machineRow, payload)).rejects.toThrow();
    }
    expect(fake.cliEvent.createMany).not.toHaveBeenCalled();
  });

  it("stores events, skips duplicates, and refreshes the machine", async () => {
    const fake = fakeDb();
    fake.cliEvent.createMany.mockResolvedValue({ count: 1 });
    fake.machine.update.mockResolvedValue(machineRow);
    const result = await ingestEvents(fake as never, machineRow, {
      hostname: "imran-mac",
      userLabel: "Imran",
      cliVersion: "1.0.2",
      events: [validEvent, { ...validEvent }, { eventId: "evt-2", type: "pass", repo: "owner/demo" }],
    });
    // One in-batch duplicate plus one already stored: 1 accepted of 3 sent.
    expect(result).toEqual({ accepted: 1, duplicates: 2 });
    const createManyArg = fake.cliEvent.createMany.mock.calls[0][0];
    expect(createManyArg.skipDuplicates).toBe(true);
    expect(createManyArg.data).toHaveLength(2);
    expect(createManyArg.data[0]).toMatchObject({ machineId: "machine-1", cliVersion: "1.0.2", type: "finding", command: "pre-commit" });
    expect(createManyArg.data[1].command).toBeNull();
    const updateArg = fake.machine.update.mock.calls[0][0];
    expect(updateArg.where).toEqual({ id: "machine-1" });
    expect(updateArg.data.hostname).toBe("imran-mac");
    expect(updateArg.data.lastSeenAt).toBeInstanceOf(Date);
  });
});

describe("CLI events route", () => {
  it("returns 401 without a machine token and 415 for non-JSON", async () => {
    const noToken = await postEvents(
      new Request("http://localhost/api/cli/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: [{ eventId: "evt-1", type: "pass" }] }),
      }),
    );
    expect(noToken.status).toBe(401);
    expect(db.cliEvent.createMany).not.toHaveBeenCalled();

    const notJson = await postEvents(
      new Request("http://localhost/api/cli/events", { method: "POST", body: "events" }),
    );
    expect(notJson.status).toBe(415);
  });

  it("accepts events for a valid token with no same-origin requirement", async () => {
    db.machine.findUnique.mockResolvedValue(machineRow);
    db.cliEvent.createMany.mockResolvedValue({ count: 1 });
    db.machine.update.mockResolvedValue(machineRow);
    const response = await postEvents(
      new Request("http://localhost/api/cli/events", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${generateMachineToken()}`,
          origin: "https://elsewhere.example",
        },
        body: JSON.stringify({ events: [{ eventId: "evt-1", type: "block", repo: "owner/demo" }] }),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ accepted: 1, duplicates: 0 });
  });
});

describe("machines admin routes", () => {
  it("returns 401 anonymous and 403 for a non-admin", async () => {
    session.mockResolvedValue(null);
    expect((await getMachines(new Request("http://localhost/api/machines"))).status).toBe(401);
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "456" });
    expect((await getMachines(new Request("http://localhost/api/machines"))).status).toBe(403);
    expect(db.machine.findMany).not.toHaveBeenCalled();
  });

  it("lists machines for an admin without any token hash", async () => {
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "123" });
    db.machine.findMany.mockResolvedValue([
      { ...machineRow, lastSeenAt: new Date(), _count: { events: 7 }, events: [{ type: "block", command: "pre-push", repo: "owner/demo", rule: "r1", cliVersion: "0.5.1", createdAt: new Date() }] },
    ]);
    db.cliEvent.groupBy.mockResolvedValue([
      { type: "block", _count: { _all: 2 } }, { type: "pass", _count: { _all: 5 } },
    ]);
    db.activity.findMany.mockResolvedValue([]);
    const response = await getMachines(new Request("http://localhost/api/machines"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { machines: Array<Record<string, unknown>>; overview: Record<string, unknown> };
    expect(body.machines[0].eventCount).toBe(7);
    expect(body.machines[0].cliVersion).toBe("0.5.1");
    expect(body.overview).toMatchObject({ reporting: 1, enrolled: 1, events7d: 7, blocked7d: 2, passed7d: 5, reinfections7d: 0, latestReinfection: null });
    expect(body.machines[0].lastEvents).toHaveLength(1);
    expect((body.machines[0].lastEvents as Array<Record<string, unknown>>)[0].command).toBe("pre-push");
    expect(JSON.stringify(body)).not.toContain("tokenHash");
  });

  it("creates a machine for an admin and returns the token once", async () => {
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "123" });
    db.machine.create.mockResolvedValue(machineRow);
    const response = await postMachine(
      new Request("http://localhost/api/machines", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ label: "Imran laptop" }),
      }),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { machine: Record<string, unknown>; token: string };
    expect(body.token).toMatch(/^rs_mach_/);
    expect(body.machine).not.toHaveProperty("tokenHash");
    expect(db.machine.create.mock.calls[0][0].data.tokenHash).toBe(hashMachineToken(body.token));
  });

  it("rejects cross-origin creation before touching the database", async () => {
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "123" });
    const response = await postMachine(
      new Request("http://localhost/api/machines", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://elsewhere.example" },
        body: JSON.stringify({ label: "Imran laptop" }),
      }),
    );
    expect(response.status).toBe(403);
    expect(db.machine.create).not.toHaveBeenCalled();
  });
});

describe("machines dashboard backend", () => {
  it("derives CLI version from the newest event that has one", async () => {
    const fake = fakeDb();
    fake.machine.findMany.mockResolvedValue([
      { ...machineRow, _count: { events: 2 }, events: [
        { type: "pass", command: "scan", repo: "a/b", rule: null, cliVersion: null, createdAt: new Date() },
        { type: "pass", command: "scan", repo: "a/b", rule: null, cliVersion: "0.5.1", createdAt: new Date() },
      ] },
    ]);
    const [machine] = await listMachines(fake as never);
    expect(machine.cliVersion).toBe("0.5.1");
    expect(JSON.stringify(machine)).not.toContain("tokenHash");
  });

  it("revokes idempotently and 404s unknown machines", async () => {
    const fake = fakeDb();
    fake.machine.updateMany.mockResolvedValue({ count: 1 });
    fake.machine.findUnique.mockResolvedValue({ ...machineRow, revokedAt: new Date() });
    await expect(revokeMachine(fake as never, "machine-1")).resolves.toMatchObject({ id: "machine-1" });
    expect(fake.machine.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "machine-1", revokedAt: null },
    }));
    fake.machine.findUnique.mockResolvedValue(null);
    await expect(revokeMachine(fake as never, "missing")).rejects.toThrow(/not found/i);
  });

  it("lists cross-machine events with a validated type filter and pagination", async () => {
    const fake = fakeDb();
    fake.cliEvent.count.mockResolvedValue(30);
    fake.cliEvent.findMany.mockResolvedValue([]);
    await expect(listCliEvents(fake as never, { type: "block", page: 2, pageSize: 10 }))
      .resolves.toMatchObject({ total: 30, page: 2, pageSize: 10 });
    expect(fake.cliEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: "block" }, skip: 10, take: 10,
    }));
    await listCliEvents(fake as never, { type: "exploded", page: -3, pageSize: 5000 });
    expect(fake.cliEvent.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {}, skip: 0, take: 100,
    }));
  });

  it("computes overview KPIs and the latest reinfection", async () => {
    const fake = fakeDb();
    const now = new Date("2026-12-31T09:00:00Z");
    fake.cliEvent.groupBy.mockResolvedValue([
      { type: "pass", _count: { _all: 10 } }, { type: "block", _count: { _all: 1 } },
      { type: "finding", _count: { _all: 2 } }, { type: "scan", _count: { _all: 3 } },
    ]);
    fake.activity.findMany.mockResolvedValue([
      { target: "owner/demo", createdAt: new Date("2026-12-31T08:00:00Z") },
      { target: "owner/demo", createdAt: new Date("2026-12-30T08:00:00Z") },
    ]);
    fake.remediation.findFirst.mockResolvedValue({ createdAt: new Date("2026-12-29T08:00:00Z") });
    const machines = [
      { ...machineRow, lastSeenAt: new Date("2026-12-31T08:30:00Z"), eventCount: 5, cliVersion: "0.5.1", lastEvents: [] },
      { ...machineRow, id: "machine-2", lastSeenAt: new Date("2026-12-28T08:30:00Z"), eventCount: 1, cliVersion: null, lastEvents: [] },
      { ...machineRow, id: "machine-3", revokedAt: new Date(), eventCount: 0, cliVersion: null, lastEvents: [] },
    ];
    const overview = await machinesOverview(fake as never, machines as never, now);
    expect(overview).toMatchObject({
      reporting: 1, enrolled: 2, quiet: 1, revoked: 1,
      events7d: 16, passed7d: 10, blocked7d: 1, findings7d: 2, scans7d: 3, reinfections7d: 1,
    });
    expect(overview.latestReinfection?.repo).toBe("owner/demo");
    expect(overview.latestReinfection?.cleanedAt).toEqual(new Date("2026-12-29T08:00:00Z"));
  });

  it("guards the events and revoke routes admin-only", async () => {
    session.mockResolvedValue(null);
    expect((await getMachineEvents(new Request("http://localhost/api/machines/events"))).status).toBe(401);
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "456" });
    expect((await getMachineEvents(new Request("http://localhost/api/machines/events"))).status).toBe(403);
    const revoke = await postRevoke(
      new Request("http://localhost/api/machines/machine-1/revoke", {
        method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: "{}",
      }),
      { params: Promise.resolve({ id: "machine-1" }) },
    );
    expect(revoke.status).toBe(403);
    expect(db.machine.updateMany).not.toHaveBeenCalled();
  });

  it("revokes for an admin and rejects cross-origin revoke", async () => {
    vi.stubEnv("ADMIN_GITHUB_IDS", "123");
    session.mockResolvedValue({ githubId: "123" });
    db.machine.updateMany.mockResolvedValue({ count: 1 });
    db.machine.findUnique.mockResolvedValue({ ...machineRow, revokedAt: new Date() });
    const ok = await postRevoke(
      new Request("http://localhost/api/machines/machine-1/revoke", {
        method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: "{}",
      }),
      { params: Promise.resolve({ id: "machine-1" }) },
    );
    expect(ok.status).toBe(200);
    const cross = await postRevoke(
      new Request("http://localhost/api/machines/machine-1/revoke", {
        method: "POST", headers: { "content-type": "application/json", origin: "https://elsewhere.example" }, body: "{}",
      }),
      { params: Promise.resolve({ id: "machine-1" }) },
    );
    expect(cross.status).toBe(403);
  });
});
