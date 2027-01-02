// The agent rows of the machines home and the project page (v3): one line per
// agent with its harness, task, last activity, status and age. The current
// project's agents come from team_status (task, harness, last_seen); other
// projects on the connected machine only have their agent panes (pane_list).
import { findProject, paneInRoot, projectOfPane, type Agent, type Pane, type Project, type Store } from "../../store";
import { resolveAgentStatus, type V3Status, v3Status } from "../../ui";
import { inboxState, paneOf, previewLine, projectName } from "../inbox/model";
import { agentStatusOf } from "./model";

export interface AgentLine {
  name: string;
  /** claude, pi, codex … (empty when unknown). */
  harness: string;
  /** The task title (else its id), or "". */
  task: string;
  /** The last thing the agent did or asked, shortened (shortActivity): a host confirm, the pane's
   * status message or last output line, as `Editing src/x.tsx` rather than `Update(src/x.tsx)`. */
  activity: string;
  status: V3Status;
  /** `4m`, `2h`, or "". */
  age: string;
  pane: Pane | null;
}

const optStr = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Unix seconds or epoch ms → epoch ms. */
export function epochMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v < 1e12 ? v * 1000 : v;
}

/** `now`, `4m`, `2h`, `3d`; "" when unknown. */
export function ago(since: number | null, now = Date.now()): string {
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  if (s < 30) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** The project the board (team_status) belongs to. */
export function boardProject(store: Store): string | null {
  return projectName(store);
}

/** Harness tool calls (`Update(src/x.tsx)`) → the verb the mockup uses (`Editing src/x.tsx`). */
const TOOL_VERB: Record<string, string> = {
  Edit: "Editing",
  MultiEdit: "Editing",
  Update: "Editing",
  Write: "Writing",
  Read: "Reading",
  Bash: "Running",
  Grep: "Searching",
  Glob: "Searching",
  Search: "Searching",
  WebFetch: "Fetching",
  WebSearch: "Searching",
  Task: "Delegating",
  Agent: "Delegating",
};
/** Longest activity kept (the row truncates further; the age is drawn apart, so it is never cut). */
export const ACTIVITY_MAX = 48;

/** Cuts `s` to `n` characters with "…", at a word break when one is near the end. */
function cap(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > n / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A short activity for an agent row (REPORT v3b 11): `Update(src/x.tsx)` → `Editing src/x.tsx`,
 * `Allow Bash(rm -rf x)? (y/n)` → `Allow rm -rf x?`, prose → its first sentence without the full stop. */
export function shortActivity(raw: string): string {
  let t = raw.trim().replace(/\s+/g, " ");
  if (!t) return "";
  t = t.replace(/\s*\((?:y\/n|Y\/n|y\/N)\)\s*\??$/, "").trim();
  const allow = /^Allow ([A-Za-z_]+)\((.*)\)\s*\??$/.exec(t);
  if (allow) return `Allow ${cap(allow[2].trim(), 24)}?`;
  if (/^Allow\b/.test(t)) return t.endsWith("?") ? `${cap(t.slice(0, -1), ACTIVITY_MAX - 1)}?` : cap(t, ACTIVITY_MAX);
  const call = /^([A-Z][A-Za-z]+)\((.*)\)$/.exec(t);
  if (call) {
    const verb = TOOL_VERB[call[1]];
    return cap(verb ? `${verb} ${call[2].trim()}` : `${call[1]} ${call[2].trim()}`, ACTIVITY_MAX);
  }
  const first = /^(.+?[.!?])\s+\S/.exec(t);
  if (first) t = first[1];
  return cap(t.replace(/\.$/, ""), ACTIVITY_MAX);
}

function activityOf(store: Store, pane: Pane | null, fallback: string): string {
  if (pane) {
    const confirm = store.confirms().find((c) => c.pane === pane.id);
    if (confirm) return shortActivity(`Allow ${confirm.tool}${confirm.why ? `: ${confirm.why}` : ""}?`);
    const msg = optStr(pane.program_status?.msg);
    if (msg) return shortActivity(msg);
    const out = previewLine(store.paneText()[pane.id]);
    if (out) return shortActivity(out);
  }
  return fallback;
}

/** When the agent's current status began: the status change this client saw (the Inbox's record),
 * else the host's last_seen. */
function sinceOf(store: Store, name: string, status: string, lastSeen: unknown): number | null {
  const seen = inboxState(store).seen()[name];
  return (seen && seen[0] === status ? seen[1] || null : null) ?? epochMs(lastSeen);
}

/** Row order (REPORT v3b 11): needs you first, then working, failed, done, idle; ties keep the host's order. */
const STATUS_RANK: Record<V3Status, number> = { "needs-you": 0, working: 1, failed: 2, done: 3, idle: 4 };

export function sortLines(lines: AgentLine[]): AgentLine[] {
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (STATUS_RANK[a.l.status] ?? 5) - (STATUS_RANK[b.l.status] ?? 5) || a.i - b.i)
    .map((x) => x.l);
}

function boardLine(store: Store, a: Agent, now: number): AgentLine {
  const pane = paneOf(store, a);
  const tasks = store.tasks();
  const taskId = optStr(a.task);
  const task = taskId
    ? (tasks.find((t) => t.id === taskId) ?? { id: taskId, title: "" })
    : tasks.find((t) => t.assignee === a.name && t.status !== "done" && t.status !== "cancelled");
  const raw = agentStatusOf(a.status, pane);
  const status = v3Status(raw);
  return {
    name: a.name,
    harness: optStr(a.harness) ?? optStr(a.kind) ?? "",
    task: task ? task.title || task.id : "",
    activity: activityOf(store, pane, status === "idle" ? "Idle" : ""),
    status,
    age: ago(sinceOf(store, a.name, raw, a.last_seen), now),
    pane,
  };
}

function paneLine(store: Store, p: Pane, now: number): AgentLine {
  const raw = resolveAgentStatus(p, p.agent?.status);
  const status = v3Status(raw);
  const name = p.agent?.name ?? p.title ?? p.id;
  return {
    name,
    harness: optStr(p.process?.name) ?? "",
    task: "",
    activity: activityOf(store, p, status === "idle" ? "Idle" : ""),
    status,
    age: ago(sinceOf(store, name, raw, null), now),
    pane: p,
  };
}

const trim = (p: string) => p.replace(/\/+$/, "");

/** `ref` (a Project, or a name / root the host's list knows) as the host lists it. */
function projectOf(store: Store, ref: Project | string): Project | null {
  return typeof ref === "string" ? findProject(store.projects(), ref) : ref;
}

/** Whether `project` is the open one: by root when the store has one, else by name. */
export function isOpenProject(store: Store, project: Project): boolean {
  const root = store.projectRoot();
  if (root && root.startsWith("/") && project.path) return trim(root) === trim(project.path);
  return boardProject(store) === project.name;
}

/**
 * Whether agent pane `pane` belongs to `project`. Panes are the connection's candi session only and
 * their ids and names repeat across sessions (every team has a `lead` on `w1:p1`): a project in
 * another session has none here; otherwise the pane must not name another root (paneInRoot) and
 * must map to this project's root, never by name alone.
 */
export function paneOfProject(store: Store, pane: Pane, project: Project): boolean {
  const here = store.session();
  if (project.session && here && project.session !== here) return false;
  if (!paneInRoot(pane, project.path)) return false;
  const owner = projectOfPane(store.projects(), pane, here);
  return !!owner && (project.path ? trim(owner.path) === trim(project.path) : owner.name === project.name);
}

/** The agent rows of `project` on the connected machine (board for the open project, else its agent
 * panes), sorted needs you → working → failed → done → idle. */
export function agentLines(store: Store, ref: Project | string, now = Date.now()): AgentLine[] {
  const project = projectOf(store, ref);
  if (!project) return [];
  if (isOpenProject(store, project) && store.board()) return sortLines(store.agents().map((a) => boardLine(store, a, now)));
  return sortLines(
    store
      .panes()
      .filter((p) => p.kind === "agent" && paneOfProject(store, p, project))
      .map((p) => paneLine(store, p, now)),
  );
}

/** A project's agent count: the team's (team_status {project}), else its agent rows. */
export function agentCount(store: Store, project: string, rows: number): number {
  return Math.max(store.projectAgentCount(project) ?? 0, rows);
}

/** Projects split for the machines home: the current one and those with agents first (most agents
 * first, else the host's order), the rest (no agents, no team) for the collapsed "Other projects". */
export function projectGroups(store: Store): { active: Project[]; other: Project[] } {
  const scored = store.projects().map((p, i) => ({ p, i, open: isOpenProject(store, p), n: agentCount(store, p.name, agentLines(store, p).length) }));
  const active = scored.filter((x) => x.n > 0 || x.open);
  const other = scored.filter((x) => !(x.n > 0 || x.open));
  active.sort((a, b) => Number(b.open) - Number(a.open) || b.n - a.n || a.i - b.i);
  return { active: active.map((x) => x.p), other: other.map((x) => x.p) };
}

/** The project section's meta: `main · 6 agents` (branch only for the current project, when git status is loaded). */
export function projectMeta(store: Store, project: Project, agents: number): string {
  const branch = isOpenProject(store, project) ? optStr(store.gitStatus()?.branch) : null;
  const n = agentCount(store, project.name, agents);
  const count = project.running ? `${n} agent${n === 1 ? "" : "s"}` : "stopped";
  return [branch, count].filter(Boolean).join(" · ");
}

/** The second line of an agent row: `Editing src/x.tsx · 4m`. */
export function activityLine(a: AgentLine): string {
  return [a.activity, a.age].filter(Boolean).join(" · ");
}
