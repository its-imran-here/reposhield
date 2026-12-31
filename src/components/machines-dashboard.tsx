"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface LastEvent { type: string; command: string | null; repo: string | null; rule: string | null; cliVersion: string | null; createdAt: string; }
interface Machine {
  id: string; label: string; hostname: string | null; userLabel: string | null;
  lastSeenAt: string | null; revokedAt: string | null; createdAt: string;
  eventCount: number; cliVersion: string | null; lastEvents: LastEvent[];
}
interface Overview {
  reporting: number; enrolled: number; quiet: number; revoked: number;
  events7d: number; passed7d: number; scans7d: number; findings7d: number; blocked7d: number;
  reinfections7d: number;
  latestReinfection: { repo: string; detectedAt: string; cleanedAt: string | null } | null;
  refreshedAt: string;
}
interface CliEvent {
  id: string; type: string; command: string | null; repo: string | null; rule: string | null;
  path: string | null; line: number | null; cliVersion: string | null; createdAt: string;
  machine: { id: string; label: string; hostname: string | null };
}
interface EmuResult {
  report: string; generatedAt: string;
  stats: { totalEvents: number; byType: Array<{ key: string; count: number }>; byMachine: Array<{ label: string; count: number }> };
}

const count = (value: number) => value.toLocaleString();
const DAY = 24 * 60 * 60 * 1000;

function relative(value: string | null): string {
  if (!value) return "Never";
  const diff = Date.now() - new Date(value).getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / (60 * 60_000))} hr ago`;
  const days = Math.floor(diff / DAY);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}
const dateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";
const dateOnly = (value: string | null) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;

type Status = { kind: "reporting" | "quiet" | "revoked"; label: string };
function statusOf(machine: Machine): Status {
  if (machine.revokedAt) return { kind: "revoked", label: "Revoked" };
  if (!machine.lastSeenAt) return { kind: "quiet", label: "No events yet" };
  const age = Date.now() - new Date(machine.lastSeenAt).getTime();
  if (age <= DAY) return { kind: "reporting", label: "Reporting" };
  const days = Math.floor(age / DAY);
  return { kind: "quiet", label: days <= 1 ? "Quiet 1 day" : `Quiet ${days} days` };
}
const pillClass = (kind: Status["kind"] | string) =>
  kind === "reporting" || kind === "pass"
    ? "border-primary/30 bg-primary/10 text-primary"
    : kind === "quiet" || kind === "finding"
      ? "border-warn/35 bg-warn/10 text-warn"
      : kind === "revoked" || kind === "block"
        ? "border-accent/35 bg-accent/10 text-accent"
        : "border-line bg-muted text-mist";

function eventTitle(event: { type: string; command: string | null }): string {
  if (event.type === "block") return event.command === "pre-commit" || event.command === "commit" ? "Commit blocked" : "Push blocked";
  if (event.type === "finding") return "Finding";
  if (event.type === "pass") return "Passed";
  return "Scan finished";
}

function ReportText({ report }: { report: string }) {
  const lines = report.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <div className="space-y-2 text-sm leading-6 text-mist">
      {lines.map((line, index) => {
        const clean = line.replace(/\*\*/g, "");
        if (/^#{1,3}\s/.test(line) || (/^[A-Z][A-Za-z /-]{2,40}:?$/.test(clean) && clean.length < 42)) {
          return <h3 key={index} className="pt-3 font-display text-sm font-semibold text-bone first:pt-0">{clean.replace(/^#{1,3}\s/, "").replace(/:$/, "")}</h3>;
        }
        if (/^[-*•]\s/.test(line)) {
          return <p key={index} className="pl-4 -indent-3">• {clean.replace(/^[-*•]\s/, "")}</p>;
        }
        return <p key={index}>{clean}</p>;
      })}
    </div>
  );
}

export function MachinesDashboard({ refreshSignal, enrollSignal }: { refreshSignal: number; enrollSignal: number }) {
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [events, setEvents] = useState<CliEvent[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState("");
  const [revoking, setRevoking] = useState("");
  const [emu, setEmu] = useState<EmuResult | null>(null);
  const [emuState, setEmuState] = useState<"idle" | "running" | "offline" | "error">("idle");
  const [emuError, setEmuError] = useState("");
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollStep, setEnrollStep] = useState(1);
  const [label, setLabel] = useState("");
  const [hostname, setHostname] = useState("");
  const [created, setCreated] = useState<{ label: string; token: string } | null>(null);
  const [enrollError, setEnrollError] = useState("");
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const emuRef = useRef<HTMLElement>(null);
  const firstEnrollSignal = useRef(enrollSignal);

  const loadMachines = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/machines", { cache: "no-store", signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "Could not load machines.");
    setMachines(body.machines ?? []);
    setOverview(body.overview ?? null);
  }, []);

  const loadEvents = useCallback(async (nextPage: number, nextFilter: string, append: boolean, signal?: AbortSignal) => {
    const params = new URLSearchParams({ page: String(nextPage), pageSize: "25" });
    if (nextFilter !== "all") params.set("type", nextFilter);
    const response = await fetch(`/api/machines/events?${params}`, { cache: "no-store", signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "Could not load CLI events.");
    setEvents((current) => (append ? [...current, ...(body.events ?? [])] : body.events ?? []));
    setEventsTotal(body.total ?? 0);
    setPage(nextPage);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    Promise.all([loadMachines(controller.signal), loadEvents(1, filter, false, controller.signal)])
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load machine data."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // filter changes reload events only, handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal, loadMachines, loadEvents]);

  useEffect(() => {
    if (enrollSignal !== firstEnrollSignal.current) {
      setEnrollStep(1); setEnrollError(""); setCreated(null); setCopied(false); setEnrollOpen(true);
    }
  }, [enrollSignal]);

  async function changeFilter(next: string) {
    setFilter(next); setLoading(true); setError(null);
    try { await loadEvents(1, next, false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load CLI events."); }
    finally { setLoading(false); }
  }

  async function revoke(machine: Machine) {
    setRevoking(machine.id); setError(null);
    try {
      const response = await fetch(`/api/machines/${encodeURIComponent(machine.id)}/revoke`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not revoke the machine.");
      setConfirmRevoke("");
      await loadMachines();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke the machine.");
    } finally { setRevoking(""); }
  }

  async function runEmu() {
    setEmuState("running"); setEmuError("");
    try {
      const response = await fetch("/api/emu/analyze", {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setEmuState(response.status === 502 || response.status === 503 ? "offline" : "error");
        setEmuError(body.error || "Emu analysis failed.");
        return;
      }
      setEmu(body as EmuResult);
      setEmuState("idle");
    } catch {
      setEmuState("offline");
      setEmuError("Emu is offline or unreachable.");
    }
  }

  async function createMachine() {
    if (!label.trim()) { setEnrollError("Give the machine a label first."); return; }
    setCreating(true); setEnrollError("");
    try {
      const response = await fetch("/api/machines", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: label.trim(), ...(hostname.trim() ? { hostname: hostname.trim() } : {}) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not create the machine.");
      setCreated({ label: body.machine.label, token: body.token });
      setEnrollStep(2);
      await loadMachines();
    } catch (cause) {
      setEnrollError(cause instanceof Error ? cause.message : "Could not create the machine.");
    } finally { setCreating(false); }
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://reposhield.imranwebstudio.me";
  const enrollCommand = created
    ? `reposhield enroll ${origin} ${created.token} "${created.label.replace(/"/g, "")}"`
    : "";
  const banner = overview?.latestReinfection;
  const bannerKey = banner ? `${banner.repo}:${banner.detectedAt}` : "";
  const emuTypeCount = (type: string) => emu?.stats.byType.find((row) => row.key === type)?.count;

  if (loading && machines === null) {
    return <div className="space-y-3" role="status" aria-label="Loading machines">{[1, 2, 3].map((n) => <div key={n} className="glass h-24 animate-pulse rounded-2xl motion-reduce:animate-none" />)}</div>;
  }
  if (error && machines === null) {
    return <section className="glass rounded-2xl p-6" role="alert"><p className="text-sm text-accent">{error}</p></section>;
  }

  return (
    <>
      {error && <p className="text-sm text-accent" role="alert">{error}</p>}

      {machines && machines.length === 0 ? (
        <section className="glass rounded-2xl px-6 py-14 text-center" aria-labelledby="machines-empty-title">
          <span className="mark mx-auto !h-14 !w-14 !rounded-2xl" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 32 32" fill="none"><path d="M16 4.5 25 7.9v6.3c0 4.7-3.4 8.1-9 10.3-5.6-2.2-9-5.6-9-10.3V7.9L16 4.5Z" stroke="#06150d" strokeWidth="2"/><path d="m11.6 16.2 3 3 5.8-6.2" stroke="#06150d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </span>
          <h2 id="machines-empty-title" className="mt-5 font-display text-xl font-semibold">No machines enrolled yet</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-mist">
            CLI reporting is off by default — a machine sends nothing until you enroll it. Once enrolled, this page shows what it
            blocked or passed, and Emu can work out where reinfection starts. Only metadata is sent: event type, repo, rule, path,
            line and file hash. No code, snippets or secrets.
          </p>
          <div className="mx-auto mt-6 grid max-w-xl gap-3 text-left text-sm leading-6 text-mist">
            <p><strong className="text-bone">1. Create the machine here.</strong> You get a token shown once — only its hash is stored.</p>
            <p><strong className="text-bone">2. Run one command on that machine:</strong> <span className="font-mono text-xs text-primary">reposhield enroll {origin} &lt;token&gt; &quot;Label&quot;</span></p>
            <p><strong className="text-bone">3. Events appear here</strong> on the next scan, pull or push. Stop any time with <span className="font-mono text-xs">reposhield enroll --off</span>.</p>
          </div>
          <button type="button" className="btn-primary mt-7 !h-10" onClick={() => { setEnrollStep(1); setEnrollOpen(true); }}>Enroll your first machine</button>
          <p className="mt-5 text-xs text-faint">Emu&rsquo;s report needs events first — with no machines enrolled there is nothing to analyse.</p>
        </section>
      ) : (
        <>
          {banner && bannerDismissed !== bannerKey && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-warn/40 bg-warn/10 p-4 sm:p-5" aria-label="Reinfection alert">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-warn">Malware returned</p>
                <p className="mt-1 max-w-3xl text-sm leading-6">
                  <span className="font-mono text-xs text-mist">{banner.repo}</span>
                  {banner.cleanedAt ? <> was cleaned on {dateOnly(banner.cleanedAt)} and flagged again {relative(banner.detectedAt).toLowerCase()}.</> : <> was flagged again {relative(banner.detectedAt).toLowerCase()} after a previous cleanup.</>}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-primary !h-9" onClick={() => emuRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>See Emu report</button>
                <button type="button" className="btn-ghost !h-9" onClick={() => setBannerDismissed(bannerKey)}>Dismiss</button>
              </div>
            </section>
          )}

          <section aria-label="Machine totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Machines reporting", value: overview?.reporting, suffix: overview ? `of ${overview.enrolled} enrolled` : "", note: overview ? `${overview.quiet} quiet · ${overview.revoked} revoked` : "", tone: "" },
              { label: "Events · last 7 days", value: overview?.events7d, suffix: "", note: overview ? `${count(overview.passed7d)} passed · ${count(overview.scans7d)} scans · ${count(overview.findings7d)} findings` : "", tone: "" },
              { label: "Blocked · last 7 days", value: overview?.blocked7d, suffix: "", note: "Pushes and commits stopped locally", tone: "text-accent" },
              { label: "Reinfections", value: overview?.reinfections7d, suffix: "", note: "Cleaned repos flagged again · 7 days", tone: "text-warn" },
            ].map((metric) => (
              <div key={metric.label} className="glass rounded-2xl p-4 sm:p-5">
                <p className="text-xs font-medium text-mist">{metric.label}</p>
                <p className={`mt-3 font-display text-3xl font-semibold tabular-nums ${metric.tone}`}>
                  {metric.value == null ? "—" : count(metric.value)}
                  {metric.suffix && <small className="ml-2 text-sm font-medium text-mist">{metric.suffix}</small>}
                </p>
                <p className="mt-2 text-xs text-mist">{metric.note}</p>
              </div>
            ))}
          </section>

          <section className="glass overflow-hidden rounded-2xl" aria-labelledby="machines-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 sm:p-5">
              <div>
                <h2 id="machines-title" className="font-display text-lg font-semibold">Enrolled machines</h2>
                <p className="mt-1 text-xs leading-5 text-mist">Reporting is opt-in per machine. Status is read from last-seen time — a machine that stops reporting goes quiet, it is never assumed clean.</p>
              </div>
              <button type="button" className="btn-ghost !h-9" onClick={() => { setEnrollStep(1); setEnrollOpen(true); }}>Enroll a machine</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <caption className="sr-only">Enrolled developer machines and their reporting status</caption>
                <thead className="border-b border-line text-xs text-mist">
                  <tr>{["Machine", "Reporting", "CLI", "Last seen", "Events", "Last event", "Action"].map((label) => <th key={label} scope="col" className="px-5 py-3 font-medium">{label}</th>)}</tr>
                </thead>
                <tbody>
                  {(machines ?? []).map((machine) => {
                    const status = statusOf(machine);
                    const last = machine.lastEvents[0];
                    return (
                      <tr key={machine.id} className="border-b border-line last:border-0 hover:bg-muted/50">
                        <td className="px-5 py-4">
                          <p className={`font-medium ${machine.revokedAt ? "text-mist" : "text-bone"}`}>{machine.label}</p>
                          <p className="mt-1 font-mono text-xs text-faint">{[machine.hostname, machine.userLabel].filter(Boolean).join(" · ") || "—"}</p>
                        </td>
                        <td className="px-5 py-4"><span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs ${pillClass(status.kind)}`}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{status.label}</span></td>
                        <td className="px-5 py-4 font-mono text-xs">{machine.cliVersion ?? "—"}</td>
                        <td className="whitespace-nowrap px-5 py-4 text-xs text-mist">
                          {machine.lastSeenAt ? <>{relative(machine.lastSeenAt)}<span className="mt-1 block text-faint">{dateTime(machine.lastSeenAt)}</span></> : "Never"}
                          {machine.revokedAt && <span className="mt-1 block text-faint">revoked {dateOnly(machine.revokedAt)}</span>}
                        </td>
                        <td className="px-5 py-4 tabular-nums">{count(machine.eventCount)}</td>
                        <td className="px-5 py-4">
                          {last ? <>
                            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${pillClass(last.type)}`}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{last.type === "block" ? "Blocked" : last.type === "finding" ? "Finding" : last.type === "pass" ? "Passed" : "Scan"}</span>
                            <span className="mt-1 block font-mono text-xs text-faint">{[last.command, last.repo].filter(Boolean).join(" · ")}</span>
                          </> : <span className="text-xs text-faint">No events yet</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4">
                          {machine.revokedAt ? <span className="text-xs text-faint">Token dead</span>
                            : confirmRevoke === machine.id ? (
                              <span className="inline-flex items-center gap-2">
                                <span className="text-xs text-accent">Revoke token?</span>
                                <button type="button" className="btn-danger !h-8" disabled={revoking === machine.id} onClick={() => revoke(machine)}>{revoking === machine.id ? "Revoking…" : "Yes"}</button>
                                <button type="button" className="btn-quiet !h-8" onClick={() => setConfirmRevoke("")}>Cancel</button>
                              </span>
                            ) : <button type="button" className="btn-danger !h-8" onClick={() => setConfirmRevoke(machine.id)}>Revoke</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <section className="glass overflow-hidden rounded-2xl" aria-labelledby="cli-events-title">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 sm:p-5">
                <div>
                  <h2 id="cli-events-title" className="font-display text-lg font-semibold">Recent CLI events</h2>
                  <p className="mt-1 text-xs leading-5 text-mist">Metadata only — type, repo, rule, path, line, file hash. No code or secrets ever leave a machine.</p>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter events">
                  {[["all", "All"], ["block", "Blocked"], ["finding", "Findings"], ["pass", "Passed"]].map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={filter === value} onClick={() => changeFilter(value)}
                      className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${filter === value ? "border-primary/45 bg-primary/10 text-primary" : "border-line text-mist hover:text-bone"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {events.length === 0 ? (
                <p className="px-5 py-12 text-center text-sm text-mist">
                  {filter === "all" ? "No CLI events yet. Events appear on the next scan, pull or push from an enrolled machine." : "No events of this type yet."}
                </p>
              ) : (
                <ul>
                  {events.map((event) => (
                    <li key={event.id} className="flex items-start gap-3 border-b border-line px-5 py-4 last:border-0 hover:bg-muted/50">
                      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${event.type === "block" ? "bg-accent/10 text-accent" : event.type === "finding" ? "bg-warn/10 text-warn" : event.type === "pass" ? "bg-primary/10 text-primary" : "bg-teal/10 text-teal"}`} aria-hidden="true">
                        {event.type === "block" ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>
                        ) : event.type === "finding" ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4 2.8 20h18.4L12 4Z"/><path d="M12 10v4.5M12 17.4v.1"/></svg>
                        ) : event.type === "pass" ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.6-4.6"/></svg>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm">
                          <strong className="font-medium">{eventTitle(event)}</strong>
                          {event.repo && <span className="break-all font-mono text-xs">{event.repo}</span>}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-mist">
                          {event.machine.label}
                          {event.rule && <> · <span className="font-mono">{event.rule}{event.path ? ` · ${event.path}${event.line ? `:${event.line}` : ""}` : ""}</span></>}
                          {!event.rule && event.path && <> · <span className="font-mono">{event.path}{event.line ? `:${event.line}` : ""}</span></>}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-xs text-faint">
                        {relative(event.createdAt)}
                        {event.command && <span className="mt-0.5 block font-mono">{event.command}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {events.length < eventsTotal && (
                <footer className="border-t border-line px-5 py-4 text-center">
                  <button type="button" className="btn-ghost !h-9" disabled={loading}
                    onClick={async () => { setLoading(true); try { await loadEvents(page + 1, filter, true); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load CLI events."); } finally { setLoading(false); } }}>
                    Load more ({count(events.length)} of {count(eventsTotal)})
                  </button>
                </footer>
              )}
            </section>

            <section ref={emuRef} className="glass scroll-mt-24 overflow-hidden rounded-2xl lg:sticky lg:top-24" aria-labelledby="emu-title">
              <div className="border-b border-line p-4 sm:p-5">
                <h2 id="emu-title" className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold">
                  Emu root-cause report
                  <span className="rounded-full border border-teal/35 bg-teal/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-teal">GPU box · WireGuard</span>
                </h2>
                <p className="mt-1 text-xs leading-5 text-mist">Last 7 days of CLI events, aggregated — Emu never sees code.</p>
              </div>
              <div className="p-4 sm:p-5">
                <div className="mb-4 grid grid-cols-4 gap-2 text-center" aria-label="Event counts, last 7 days">
                  {[
                    { label: "Passed", value: emuTypeCount("pass") ?? overview?.passed7d, tone: "text-primary" },
                    { label: "Findings", value: emuTypeCount("finding") ?? overview?.findings7d, tone: "text-warn" },
                    { label: "Blocked", value: emuTypeCount("block") ?? overview?.blocked7d, tone: "text-accent" },
                    { label: "Machines", value: emu?.stats.byMachine.length ?? overview?.enrolled, tone: "" },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl border border-line bg-muted/60 px-1 py-2.5">
                      <b className={`block font-display text-lg tabular-nums ${stat.tone}`}>{stat.value == null ? "—" : count(stat.value)}</b>
                      <span className="text-[10px] uppercase tracking-wide text-mist">{stat.label}</span>
                    </div>
                  ))}
                </div>
                {emuState === "offline" || emuState === "error" ? (
                  <div className="py-4 text-center">
                    <h3 className="font-display text-base font-semibold">Emu is offline or unreachable</h3>
                    <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-mist">
                      The GPU box did not answer. Machines and events are unaffected — only this report is missing.
                      Check the WireGuard link, then run the analysis again.
                    </p>
                    {emuError && <p className="mt-3 font-mono text-xs text-faint">{emuError}</p>}
                  </div>
                ) : emu ? (
                  <ReportText report={emu.report} />
                ) : (
                  <div className="py-4 text-center">
                    <h3 className="font-display text-base font-semibold">No report yet</h3>
                    <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-mist">
                      Run the analysis and Emu will read the last 7 days of events and name the likely patient-zero machine.
                      Reports are generated on demand and are not stored.
                    </p>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
                <p className="text-xs leading-5 text-faint">
                  {emu ? <>Generated {dateTime(emu.generatedAt)} · qwen2.5-14b-awq<br />Generated on demand, not stored</> : <>qwen2.5-14b-awq<br />Generated on demand, not stored</>}
                </p>
                <button type="button" className="btn-primary !h-9" disabled={emuState === "running"} onClick={runEmu}>
                  {emuState === "running" ? "Asking Emu…" : emu ? "Run again" : "Run analysis"}
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {enrollOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="enroll-title"
          onClick={(event) => { if (event.target === event.currentTarget) setEnrollOpen(false); }}>
          <div className="modal-glass modal-arrive max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-auto rounded-2xl p-6">
            {enrollStep === 1 ? (
              <>
                <h2 id="enroll-title" className="font-display text-xl font-semibold">Enroll a machine</h2>
                <p className="mt-2 text-sm leading-6 text-mist">Name the machine so you recognise it in reports. Creating it issues a token — shown once, only its hash is stored.</p>
                <label className="mt-5 block text-xs text-mist">Machine label
                  <input className="field mt-1.5 !h-10 !w-full" type="text" maxLength={120} value={label} autoFocus
                    placeholder="e.g. Office workstation" autoComplete="off" onChange={(event) => setLabel(event.target.value)} />
                </label>
                <label className="mt-4 block text-xs text-mist">Hostname <span className="text-faint">(optional — filled in automatically on first event)</span>
                  <input className="field mt-1.5 !h-10 !w-full" type="text" maxLength={120} value={hostname}
                    placeholder="e.g. softvence-pc" autoComplete="off" onChange={(event) => setHostname(event.target.value)} />
                </label>
                {enrollError && <p className="mt-4 text-sm text-accent" role="alert">{enrollError}</p>}
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn-quiet !h-10" onClick={() => setEnrollOpen(false)}>Cancel</button>
                  <button type="button" className="btn-primary !h-10" disabled={creating} onClick={createMachine}>{creating ? "Creating…" : "Create machine & token"}</button>
                </div>
              </>
            ) : created && (
              <>
                <h2 id="enroll-title" className="font-display text-xl font-semibold">Run this on {created.label}</h2>
                <p className="mt-2 text-sm leading-6 text-mist">One command turns reporting on. Guard verdicts do not change — reporting only observes.</p>
                <div className="mt-4 break-all rounded-xl border border-line bg-black/40 p-4 font-mono text-xs leading-5 text-primary">{enrollCommand}</div>
                <div className="mt-3 flex items-stretch gap-2">
                  <div className="flex flex-1 items-center break-all rounded-xl border border-line bg-black/40 px-4 py-3 font-mono text-xs" aria-label="Machine token">{created.token}</div>
                  <button type="button" className="btn-ghost !h-auto"
                    onClick={async () => { try { await navigator.clipboard.writeText(enrollCommand); setCopied(true); } catch { setCopied(false); } }}>
                    {copied ? "Copied" : "Copy command"}
                  </button>
                </div>
                <p className="mt-4 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm leading-6 text-warn">
                  This token is shown once and cannot be recovered — if it is lost, revoke the machine and enroll again.
                </p>
                <p className="mt-4 text-xs leading-5 text-faint">
                  Sent per event: type, repository, rule, repo-relative path, line and file hash. No code, snippets or secrets leave
                  the machine. Stop any time with <span className="font-mono">reposhield enroll --off</span>, or revoke the token here.
                </p>
                <div className="mt-6 flex justify-end">
                  <button type="button" className="btn-primary !h-10" onClick={() => { setEnrollOpen(false); setLabel(""); setHostname(""); setCreated(null); }}>Done</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
