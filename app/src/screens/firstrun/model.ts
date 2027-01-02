// First run / connect (v4 §3.6): the live checklist as pure data. Each step is
// ok / running / pending / warn / error with one line and, when something is
// wrong, the fix command to run. No UI here, so every state is easy to test.
import type { ConnState, HostInfo, Machine, Project } from "../../store";
import { INSTALL_COMMAND, stdioError, type StdioError } from "../../ui";

export type Choice = "local" | "ssh" | "pair";
export type StepState = "ok" | "running" | "pending" | "warn" | "error";
export type StepId = "reachable" | "jonggrang" | "project" | "logins";

/** A harness's sign-in as far as anything can tell: harness_status (0.50) reports it; an older host
 * (or a harness it can't check) is "unknown". */
export type LoginState = "ok" | "logged_out" | "missing" | "unknown";

export interface HarnessLogin {
  harness: string;
  state: LoginState;
  /** 0.54 `logged_in_source`, where the sign-in was found: "credential file" or "env key" (never
   * a value; absent on an older host or when nothing was found). */
  source?: string;
}

/** A 0.54 `logged_in_source` as the login row's words; null for none / unknown / an older host. */
export function loginSource(src: string | null | undefined): string | null {
  return src === "credential_file" ? "credential file" : src === "env" ? "env key" : null;
}

/** A login row's text: `claude signed in · credential file`, `pi sign-in unknown`, … */
export function loginText(l: HarnessLogin): string {
  const state = { ok: "signed in", unknown: "sign-in unknown", missing: "not installed", logged_out: "not logged in" }[l.state];
  return `${l.harness} ${state}${l.state === "ok" && l.source ? ` · ${l.source}` : ""}`;
}

export interface Step {
  id: StepId;
  title: string;
  state: StepState;
  /** Right-hand detail (`local socket · 2 ms`, the version, the chosen project). */
  detail: string | null;
  /** One line on what a warning or failure means. */
  line: string | null;
  /** The command that fixes it, for the mono box (Copy / Run in terminal). */
  fix: string | null;
  /** A comment after the command (`# then type /login`). */
  fixNote?: string | null;
}

export interface CheckInput {
  /** The machine the checks are about (null: none chosen or saved yet). */
  machine: Machine | null;
  conn: ConnState;
  /** host_info of the connected machine, if read. */
  host: HostInfo | null;
  /** True while host_info is being read (or it is not asked for yet). */
  hostLoading: boolean;
  /** The host has no host_info (0.47): jonggrang is there, its version unknown. */
  hostUnsupported: boolean;
  /** Round trip of the last host_info read (ms). */
  latencyMs: number | null;
  /** Projects on the machine, once listed (null: not listed yet). */
  projects: Project[] | null;
  chosen: string | null;
  /** Harnesses the chosen project's team uses, and what is known of their logins. */
  logins: HarnessLogin[];
  /** Harnesses the user chose to go on without. */
  skipped: string[];
  /** "Use this computer" but no jonggrang was found on this computer. */
  localMissing?: boolean;
  /** Where the host's jonggrang binary is, found locally (host_info `path`, on 0.50, wins). */
  jonggrangPath?: string | null;
}

/** The ssh target, or "this computer". */
export function hostLabel(m: Machine | null): string {
  if (!m) return "this computer";
  const k = m.kind ?? m.transport;
  return k === "ssh" ? (m.target ?? m.ticket ?? m.name) : k === "local" ? "this computer" : m.name;
}

const TRANSPORT: Record<string, string> = { local: "local socket", ssh: "ssh", iroh: "tunnel", lite: "LAN", mock: "demo" };

/** `local socket · 2 ms`. */
export function reachDetail(m: Machine | null, conn: ConnState, latencyMs: number | null): string {
  const t = conn.transport && conn.transport !== "mock" ? conn.transport : (m?.kind ?? m?.transport ?? "");
  return [TRANSPORT[t] ?? t, latencyMs != null ? `${Math.max(0, Math.round(latencyMs))} ms` : null].filter(Boolean).join(" · ");
}

/** The command that signs a harness in (run it, then follow its prompt). */
export function loginFix(harness: string): { fix: string; note: string | null } {
  const h = harness.toLowerCase();
  if (h === "pi") return { fix: "pi", note: "# then type /login" };
  if (h === "claude") return { fix: "claude", note: "# then type /login" };
  if (h === "codex") return { fix: "codex login", note: null };
  return { fix: h, note: "# then sign in" };
}

/** The harnesses of a team (agent `harness` or `kind`), once each, in first-seen order. */
export function teamHarnesses(agents: { harness?: string | null; kind?: string | null }[]): string[] {
  const out: string[] = [];
  for (const a of agents) {
    const h = (a.harness ?? a.kind ?? "").trim().toLowerCase();
    if (h && !out.includes(h)) out.push(h);
  }
  return out;
}

/** Newest first (v6 F9): running before stopped, then the most recent activity (`last_used`), then name. */
export const byActivity = (a: Project, b: Project): number =>
  Number(b.running) - Number(a.running) || (b.last_used ?? 0) - (a.last_used ?? 0) || a.name.localeCompare(b.name);

/**
 * The project picked by default (v6 F9): the most recently used running one (the team just
 * started), else the current one (the connection's scope), else the most recent one.
 */
export function defaultProject(projects: Project[], current: string | null): string | null {
  const sorted = [...projects].sort(byActivity);
  if (sorted[0]?.running) return sorted[0].name;
  if (current && projects.some((p) => p.name === current)) return current;
  return sorted[0]?.name ?? null;
}

/**
 * What tells projects with the same name apart (v6 F9): the shortest tail of the parent folders
 * that differs (`~/work/feat-test` vs `/tmp/feat-test` → `work/`, `tmp/`). Null for a name used once.
 */
export function distinctParent(p: Project, all: Project[]): string | null {
  const twins = all.filter((x) => x.name === p.name && (x.path || x.name) !== (p.path || p.name));
  if (twins.length === 0) return null;
  const parts = (path: string) => shortPath(path).split("/").filter(Boolean).slice(0, -1);
  const mine = parts(p.path);
  for (let n = 1; n <= mine.length; n++) {
    const tail = mine.slice(-n).join("/");
    if (twins.every((t) => parts(t.path).slice(-n).join("/") !== tail)) return `${tail}/`;
  }
  return shortPath(p.path);
}

/** A folder name `jonggrang projects new` takes (one path component), or the reason it doesn't. */
export function newProjectName(raw: string): { name: string | null; error: string | null } {
  const name = raw.trim();
  if (!name) return { name: null, error: null };
  if (name === "." || name === ".." || /[/\\\s]/.test(name)) return { name: null, error: "One folder name: no spaces or slashes." };
  if (!/^[\w.-]+$/.test(name)) return { name: null, error: "Letters, digits and . _ - only." };
  return { name, error: null };
}

/**
 * The command that creates a project and starts its team (v6 F9): `projects new` makes
 * `<projects folder>/<name>` with git init and prints its path. The store has no project_new call
 * yet (bridge gap), so First run offers the command with Copy / Run in terminal.
 */
export const newProjectCommand = (name: string): string => `cd "$(jonggrang projects new ${name})" && jonggrang up`;

/** The command that fixes jonggrang itself on the machine: attach for a stopped one over ssh, the
 * install for a missing / old one; a 0.54 startup failure other than `version` has none (its hint
 * says what to do). */
function jgFix(p: StdioError, ssh: boolean, host: string): string | null {
  if (p.code === "startup") return p.startup === "version" ? INSTALL_COMMAND : p.startup === "not_running" && ssh ? `jonggrang attach --remote ${host}` : null;
  return p.code === "exited" && ssh ? `jonggrang attach --remote ${host}` : INSTALL_COMMAND;
}

/** The four checks, in order. A step after a failed or unfinished one is pending (◯). */
export function checklist(i: CheckInput): Step[] {
  const host = hostLabel(i.machine);
  const ssh = (i.machine?.kind ?? i.machine?.transport) === "ssh";
  const mine = i.machine !== null && i.conn.machine === i.machine.name;
  const state = mine ? i.conn.state : "idle";
  const online = state === "online";
  const connecting = mine && (state === "connecting" || (state === "idle" && i.conn.reason == null));
  const problem = mine && !online && !connecting && i.conn.reason ? stdioError(i.conn.reason, host) : null;
  // jonggrang itself is the problem (not the path to the machine): the machine was reached.
  const jgProblem = problem && (problem.code === "jonggrang_missing" || problem.code === "jonggrang_old" || problem.code === "exited" || problem.code === "startup");
  const stopped = mine && state === "stopped";

  const pending = (id: StepId, title: string): Step => ({ id, title, state: "pending", detail: null, line: null, fix: null });

  // 1. reachable
  let reach: Step;
  if (i.localMissing && !i.machine) {
    const reachOk: Step = { id: "reachable", title: "Reachable", state: "ok", detail: "this computer", line: null, fix: null };
    const missing: Step = { id: "jonggrang", title: "jonggrang found", state: "error", detail: null, line: "jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin). Install it, then Re-check.", fix: INSTALL_COMMAND };
    return [reachOk, missing, pending("project", "Project chosen"), pending("logins", "Agent logins")];
  }
  if (!i.machine) reach = { ...pending("reachable", "Reachable"), line: "Pick a machine above." };
  else if (online || jgProblem || stopped) reach = { id: "reachable", title: "Reachable", state: "ok", detail: reachDetail(i.machine, i.conn, online ? i.latencyMs : null), line: null, fix: null };
  else if (connecting) reach = { id: "reachable", title: "Reachable", state: "running", detail: ssh ? `ssh ${host}` : null, line: null, fix: null };
  else if (problem) {
    const fix =
      problem.code === "ssh_missing" ? null : problem.code === "ssh_auth" ? `ssh-copy-id ${host}` : problem.code === "ssh_host_key" || problem.code === "unreachable" ? `ssh ${host} true` : null;
    reach = { id: "reachable", title: "Reachable", state: problem.code === "unreachable" ? "warn" : "error", detail: null, line: `${problem.title}. ${problem.hint}`, fix };
  } else if (mine && state !== "idle") {
    reach = { id: "reachable", title: "Reachable", state: "error", detail: null, line: i.conn.reason ?? state.replace(/_/g, " "), fix: null };
  } else reach = pending("reachable", "Reachable");

  // 2. jonggrang found
  let jg: Step;
  if (reach.state !== "ok") jg = pending("jonggrang", "jonggrang found");
  else if (jgProblem) {
    jg = {
      id: "jonggrang",
      title: "jonggrang found",
      state: "error",
      detail: null,
      line: `${problem!.title}. ${problem!.hint}`,
      fix: jgFix(problem!, ssh, host),
    };
  } else if (stopped) {
    jg = { id: "jonggrang", title: "jonggrang found", state: "error", detail: null, line: "jonggrang is installed but not running there.", fix: ssh ? `jonggrang attach --remote ${host}` : "jonggrang up" };
  } else if (i.host) jg = { id: "jonggrang", title: "jonggrang found", state: "ok", detail: jonggrangDetail(i.host.version, hostPath(i.host) ?? i.jonggrangPath), line: null, fix: null };
  else if (i.hostUnsupported)
    jg = { id: "jonggrang", title: "jonggrang found", state: "ok", detail: jonggrangDetail("version not reported (older host)", i.jonggrangPath), line: null, fix: null };
  else jg = { id: "jonggrang", title: "jonggrang found", state: i.hostLoading ? "running" : "ok", detail: i.jonggrangPath ? shortHome(i.jonggrangPath) : null, line: null, fix: null };

  // 3. project chosen
  let project: Step;
  if (jg.state !== "ok") project = pending("project", "Project chosen");
  else if (i.projects === null) project = { id: "project", title: "Project chosen", state: "running", detail: null, line: null, fix: null };
  else if (i.projects.length === 0)
    project = { id: "project", title: "Project chosen", state: "warn", detail: null, line: `No projects on ${host} yet. Start a team in a repository there:`, fix: "cd <your repo> && jonggrang up" };
  else if (i.chosen && i.projects.some((p) => p.name === i.chosen)) project = { id: "project", title: "Project chosen", state: "ok", detail: i.chosen, line: null, fix: null };
  else project = { id: "project", title: "Project chosen", state: "pending", detail: null, line: "Pick a project below.", fix: null };

  // 4. agent logins (the host cannot report them yet: unknown is not a failure)
  let logins: Step;
  const live = i.logins.filter((l) => !i.skipped.includes(l.harness));
  const bad = live.filter((l) => l.state === "logged_out" || l.state === "missing");
  if (project.state !== "ok") logins = pending("logins", "Agent logins");
  else if (i.logins.length === 0) logins = { id: "logins", title: "Agent logins", state: "ok", detail: "no agents yet", line: null, fix: null };
  else if (bad.length > 0) {
    const b = bad[0];
    const f = loginFix(b.harness);
    const others = live.filter((l) => l.state === "ok").map((l) => l.harness);
    const what = b.state === "missing" ? `${b.harness} is not installed on ${host}` : `${b.harness} agents can't start until ${b.harness} is logged in on ${host}`;
    logins = {
      id: "logins",
      title: "Agent logins",
      state: others.length > 0 ? "warn" : "error",
      detail: null,
      line: `${what}.${others.length > 0 ? ` ${others.map(cap).join(", ")} agents work now.` : ""}`,
      fix: b.state === "missing" ? null : f.fix,
      fixNote: b.state === "missing" ? null : f.note,
    };
  } else if (live.some((l) => l.state === "unknown")) {
    const u = live.find((l) => l.state === "unknown")!;
    const f = loginFix(u.harness);
    logins = {
      id: "logins",
      title: "Agent logins",
      state: "ok",
      detail: null,
      line: `${host === "this computer" ? "This computer" : host} can't report sign-ins yet. If an agent won't start, sign in there:`,
      fix: f.fix,
      fixNote: f.note,
    };
  } else logins = { id: "logins", title: "Agent logins", state: "ok", detail: null, line: null, fix: null };

  return [reach, jg, project, logins];
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The harnesses that failed while another works: each gets "Continue without <harness>". */
export function partialFailures(i: CheckInput): string[] {
  const live = i.logins.filter((l) => !i.skipped.includes(l.harness));
  const ok = live.some((l) => l.state === "ok" || l.state === "unknown");
  return ok ? live.filter((l) => l.state === "logged_out" || l.state === "missing").map((l) => l.harness) : [];
}

/** Open app is enabled once the first three checks pass and no harness that is not skipped is hard-failing alone. */
export function canOpen(steps: Step[]): boolean {
  return steps.slice(0, 3).every((s) => s.state === "ok") && steps[3].state !== "error" && steps[3].state !== "pending";
}

/** The glyph of a step (with its colour it is never colour alone). */
/** The drawn icon of a step state (v5 §7: circled icons; running is a spinner, not an icon). */
export function stepIcon(s: StepState): "circle-check" | "circle-x" | "circle-alert" | "circle-dashed" {
  return ({ ok: "circle-check", running: "circle-dashed", pending: "circle-dashed", warn: "circle-alert", error: "circle-x" } as const)[s];
}

/** Each team harness's sign-in from harness_status (null: the host can't report it → unknown). */
export function harnessLogins(
  team: string[],
  status: { harness: string; installed: boolean; logged_in: boolean | "unknown"; logged_in_source?: string | null }[] | null,
): HarnessLogin[] {
  return team.map((h) => {
    const s = status?.find((x) => x.harness.toLowerCase() === h.toLowerCase());
    if (!s) return { harness: h, state: "unknown" };
    if (!s.installed) return { harness: h, state: "missing" };
    const state: LoginState = s.logged_in === true ? "ok" : s.logged_in === false ? "logged_out" : "unknown";
    const source = loginSource(s.logged_in_source);
    return source ? { harness: h, state, source } : { harness: h, state };
  });
}

/** A project root shown home-relative (`/home/me/code/app` → `~/code/app`), with ` · branch` when known. */
export function shortPath(path: string, branch?: string | null): string {
  const p = path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~").replace(/^\/root(?=\/|$)/, "~");
  return branch ? `${p} · ${branch}` : p;
}

export function stepGlyph(s: StepState): string {
  return { ok: "✓", running: "◌", pending: "◯", warn: "⚠", error: "✗" }[s];
}

/** "2h ago", "yesterday", "3d ago" from unix seconds; null when unknown. */
export function lastUsed(secs: number | null | undefined, now = Date.now()): string | null {
  if (!secs) return null;
  const d = Math.max(0, now / 1000 - secs);
  if (d < 90) return "just now";
  if (d < 3600) return `${Math.round(d / 60)}m ago`;
  if (d < 86400) return `${Math.round(d / 3600)}h ago`;
  if (d < 2 * 86400) return "yesterday";
  return `${Math.round(d / 86400)}d ago`;
}

/** `/home/me/.local/bin/jonggrang` → `~/.local/bin/jonggrang`. */
export function shortHome(path: string): string {
  return path.replace(/^\/(home|Users)\/[^/]+(?=\/|$)/, "~");
}

/**
 * The binary's path if host_info carries one: 0.50 sends `path`, 0.49 none (then the local
 * lookup, if any, is shown); `exe` / `bin_path` are read too, without a type change.
 */
export function hostPath(host: HostInfo | null): string | null {
  if (!host) return null;
  const h = host as unknown as Record<string, unknown>;
  for (const k of ["path", "exe", "bin_path", "binary"]) if (typeof h[k] === "string" && h[k]) return h[k] as string;
  return null;
}

/** "jonggrang found" detail: the version, then the path when known (`0.49.0 · ~/.local/bin/jonggrang`). */
export function jonggrangDetail(version: string | null, path: string | null | undefined): string | null {
  return [version, path ? shortHome(path) : null].filter(Boolean).join(" · ") || null;
}

// ---------------------------------------------------------------- project picker

/** Projects shown before "Show all N": hosts can have 20+, and Agent logins / Open app must stay above the fold. */
export const PICKER_CAP = 5;

export interface PickerView {
  /** The rows to draw, in order. */
  shown: Project[];
  /** Every project on the machine. */
  total: number;
  /** Whether a "Show all N" row is drawn (collapsed and more than the cap). */
  more: boolean;
}

/**
 * The picker's rows, newest first (v6 F9: running, then last activity, then name; it was most
 * agents first, which buried the project just started). Collapsed, the first PICKER_CAP, plus the
 * chosen one (a name, or a root path: names repeat) if it falls outside them. Expanded, every
 * project whose name or path contains `filter` (case ignored).
 */
export function pickerProjects(projects: Project[], chosen: string | null, opts: { expanded: boolean; filter?: string }): PickerView {
  const sorted = [...projects].sort(byActivity);
  const total = sorted.length;
  if (opts.expanded) {
    const q = (opts.filter ?? "").trim().toLowerCase();
    const shown = q ? sorted.filter((p) => p.name.toLowerCase().includes(q) || (p.path ?? "").toLowerCase().includes(q)) : sorted;
    return { shown, total, more: false };
  }
  if (total <= PICKER_CAP) return { shown: sorted, total, more: false };
  const shown = sorted.slice(0, PICKER_CAP);
  const pick = chosen ? (sorted.find((p) => p.path === chosen) ?? sorted.find((p) => p.name === chosen)) : undefined;
  if (pick && !shown.includes(pick)) shown.push(pick);
  return { shown, total, more: true };
}

// ---------------------------------------------------------------- relaunch

/** The machine and project the app last had open (kept across launches). */
export interface LastOpened {
  machine: string;
  project: string | null;
}

export interface RelaunchInput {
  last: LastOpened;
  conn: ConnState;
  /** Whether the last machine is among the saved machines (null: the list is not read yet). */
  machineKnown: boolean | null;
  /** Projects on the machine once listed (null: not listed yet). */
  projects: Project[] | null;
  /** The silent checks ran out of time. */
  timedOut?: boolean;
}

export type RelaunchVerdict = { verdict: "wait" } | { verdict: "open" } | { verdict: "fail"; reason: string };

/**
 * On launch, the silent checks for the last project: reachable, jonggrang found (it answered)
 * and the project still there. "open" goes straight in; "fail" shows First run with the reason.
 */
export function relaunchCheck(i: RelaunchInput): RelaunchVerdict {
  const { machine, project } = i.last;
  if (i.machineKnown === false) return { verdict: "fail", reason: `${machine} is no longer a saved machine.` };
  const mine = i.conn.machine === machine;
  const st = mine ? i.conn.state : "idle";
  if (st === "online") {
    if (project === null) return { verdict: "open" };
    if (i.projects === null) return i.timedOut ? { verdict: "fail", reason: `${machine} did not list its projects in time.` } : { verdict: "wait" };
    return i.projects.some((p) => p.name === project) ? { verdict: "open" } : { verdict: "fail", reason: `${project} is not on ${machine} anymore.` };
  }
  const waiting = st === "connecting" || (st === "idle" && !(mine && i.conn.reason));
  if (waiting) return i.timedOut ? { verdict: "fail", reason: `${machine} did not answer in time.` } : { verdict: "wait" };
  return { verdict: "fail", reason: mine && i.conn.reason ? i.conn.reason : `${machine}: ${st.replace(/_/g, " ")}.` };
}
