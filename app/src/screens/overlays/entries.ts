// The v4 ⌘K palette's entries (design/v4-SPEC.md §3.7) with what choosing each
// does, in four groups: Commands (contextual ones first: Approve <task> while a
// review waits for the user; then views, the overlays' own, the shell's extras
// and its menu), Agents (and shells), Tasks, Files (paths the board has seen).
// Shortcuts come from the §4 keymap. Pure over the store: no UI.
import type { MenuItem } from "nsh/desktop";
import type { AgentState, AgentView, Store } from "../../store";
import { TASK_STATUS, type IconName, type PaletteItem, type TaskStatus, type V3Status, type V3Tone } from "../../ui";
import { shortPath } from "../firstrun/model";
import { openTaskDrawer } from "../drawer";
import type { NavItem, OpenMode, ShellApi, ViewId } from "../types";
import type { OverlayController, Prefix } from "./controller";
import { formatShortcut, keyOf, menuCommands, type KeymapRow } from "./keymap";
import { canNewShell, newShellLabel, openNewShell } from "./menus";
import { projectName, shellName, shellPanes, shellSubtitle, switchToProject } from "./status";
import { requestComposerFocus } from "../../shell/menu";

/** A command the shell adds to the palette (toggle sidebar, split…). */
export interface PaletteCommand {
  id: string;
  label: string;
  /** Raw binding (`mod+d`) or a display hint. */
  shortcut?: string;
  run: () => void;
}

/**
 * What a v3 palette row draws at its left, from the entry's data (never a font
 * glyph): a harness icon, a project's letter avatar, a status mark, or a small
 * raised letter square (shells, files, views, machines).
 */
export type PaletteMark =
  | { kind: "harness"; harness: string }
  | { kind: "avatar"; name: string }
  | { kind: "status"; status: V3Status } // dots / spinner only: a pill status goes in `status`
  | { kind: "letter"; letter: string; mono?: boolean }
  | { kind: "icon"; icon: IconName; tone?: V3Tone };

/** A status pill's tone (§2): working blue, needs-you amber, failed red, blocked violet, done green. */
export type PillTone = "blue" | "amber" | "red" | "violet" | "green" | "neutral";

/** A row of a v3 palette (Go to Anything, the sessions switcher). `glyph` is unused in v3. */
export interface PaletteRow extends PaletteItem {
  mark?: PaletteMark;
  /** A mono code before the label (a task id). */
  code?: string;
  /** A status pill at the right (§2 labels). */
  pill?: { label: string; tone: PillTone };
  /** A status drawn at the right (StatusIndicator; idle draws nothing). */
  status?: V3Status;
  /** A shortcut, already formatted (`Ctrl+Shift+B`), drawn as a mono keycap. */
  shortcut?: string;
  /** A red label (Kill session…). */
  destructive?: boolean;
}

export interface PaletteEntry extends PaletteRow {
  /** Listed only once the query has words (one row per agent: Message / Stop <agent>). */
  searchOnly?: boolean;
  /** Opens / runs it. `mode` is how to open an item (Return: tab, the split row: split). */
  run: (mode: OpenMode) => void;
}

export interface EntryContext {
  store: Store;
  shell: ShellApi;
  controller: OverlayController;
  /** The shell's application menu (its key map); its commands join the palette. */
  menu?: readonly (MenuItem | null | undefined | false)[];
  commands?: PaletteCommand[];
  /** The §4 keymap (shell/menu.ts keymap()): the shortcuts commands show. */
  keymap?: readonly KeymapRow[];
}

/** The four groups, in order (§3.7), and the prefix that scopes each. */
export const SECTIONS = ["Commands", "Agents", "Tasks", "Files"] as const;
export const SECTION_PREFIX: Record<string, Prefix> = { Commands: ">", Agents: "@", Tasks: "#", Files: "/" };

const VIEWS: [ViewId, string, number | null, IconName][] = [
  ["board", "Board", 0, "kanban"],
  ["inbox", "Inbox", 2, "tray"],
  ["activity", "Activity", null, "bell"],
  ["files", "Files", null, "file"],
  ["memory", "Memory", null, "file-text"],
  ["machines", "Machines", null, "server"],
];

const taskSpec = (s?: string | null) => TASK_STATUS[(s ?? "queued") as TaskStatus] ?? TASK_STATUS.queued;

/** A task's status as the one v3 mark: running = spinner, gate failed = red, blocked/approval = amber. */
export function taskV3Status(s?: string | null): V3Status {
  switch (s) {
    case "running":
    case "claimed":
      return "working";
    case "done":
      return "done";
    case "review":
      return "failed";
    case "blocked":
    case "approval":
    case "waiting":
      return "needs-you";
    default:
      return "idle";
  }
}

/** A task's §2 pill: Working, Review (waiting on a lane), Failed (gate failed), Blocked, Done, Queued. */
export function taskPill(s?: string | null): { label: string; tone: PillTone } {
  switch (s) {
    case "running":
    case "claimed":
      return { label: "Working", tone: "blue" };
    case "approval":
      return { label: "Review", tone: "neutral" };
    case "review":
      return { label: "Failed", tone: "red" };
    case "blocked":
    case "waiting":
      return { label: "Blocked", tone: "violet" };
    case "done":
      return { label: "Done", tone: "green" };
    default:
      return { label: "Queued", tone: "neutral" };
  }
}

const AGENT_PILL: Record<AgentState, { label: string; tone: PillTone } | undefined> = {
  "needs-you": { label: "Needs you", tone: "amber" },
  failed: { label: "Failed", tone: "red" },
  blocked: { label: "Blocked", tone: "violet" },
  working: { label: "Working", tone: "blue" },
  idle: { label: "Idle", tone: "neutral" },
  done: { label: "Done", tone: "green" },
};

/** Where a role sits in the sidebar: the lead, then workers (and any other role), reviewers last. */
const roleRank = (role: string | null | undefined) => (role === "lead" ? 0 : role === "reviewer" ? 2 : 1);

/**
 * Sidebar order (v6 F5): the lead, then workers by name, reviewers last. Stable: an agent's state
 * is its badge, never a sort key. The sidebar (`sortAgentViews`) and ⌘1…⌘9 use this same order,
 * so the palette's keycaps, the sidebar's and the keys agree (v6 F13: agents numbered from 1).
 */
export function agentOrder(views: AgentView[]): AgentView[] {
  return [...views].sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.name.localeCompare(b.name, undefined, { numeric: true }) || a.id.localeCompare(b.id));
}

/** Agent rows with a digit key (⌘1…⌘9): the menu's SHORTCUTS.agentKeys. */
export const AGENT_KEYS = 9;

/** Paths the board has seen: leases and the open task's paths (no file listing in the API). */
export function seenPaths(store: Store): string[] {
  const set = new Set<string>();
  for (const l of store.board()?.leases ?? []) set.add(l.glob);
  for (const p of store.taskDetail()?.paths ?? []) set.add(p);
  return [...set].sort();
}

/**
 * ⌘L after the screen it opens has mounted: the Board's lead composer and the agent's Composer
 * ignore the request value they mount with, so the bump waits a turn.
 */
const focusComposerSoon = () => setTimeout(requestComposerFocus, 0);

const isBinding = (s: string) => s.includes("+") && /^[a-z0-9+,./\\[\]-]+$/.test(s);

/** Every entry, grouped, before the query filters it. */
export function paletteEntries(ctx: EntryContext): PaletteEntry[] {
  const { store, shell, controller } = ctx;
  const km = ctx.keymap ?? [];
  const out: PaletteEntry[] = [];
  const machine = store.conn().machine;
  const project = projectName(store);
  const open = (item: NavItem) => (mode: OpenMode) => shell.open(item, mode);

  // ---- Commands: contextual first.
  const labels = new Set<string>();
  const command = (
    id: string,
    label: string,
    run: () => void,
    o: { shortcut?: string; hint?: string; disabled?: boolean; keywords?: string[]; icon?: IconName; tone?: V3Tone; searchOnly?: boolean } = {},
  ) => {
    if (labels.has(label)) return;
    labels.add(label);
    const sc = o.shortcut;
    out.push({
      id: `cmd:${id}`,
      label,
      section: "Commands",
      hint: o.hint,
      keywords: o.keywords,
      // v5 §9: every command has a leading icon (menu commands without one get a neutral chevron).
      mark: { kind: "icon", icon: o.icon ?? "chevron", tone: o.tone ?? "muted" },
      // Raw bindings (`mod+d`, from the menu) are formatted; keymap keys already are.
      shortcut: sc ? (isBinding(sc) ? formatShortcut(sc) : sc) : undefined,
      disabled: o.disabled ?? false,
      searchOnly: o.searchOnly,
      run: () => run(),
    });
  };
  const reviews = store.attentionIn("reviews").filter((x) => x.kind === "review" && x.task);
  for (const r of reviews) {
    const t = r.task!;
    const lanes = r.lanes ?? [];
    command(`approve:${t.id}`, `Approve ${t.id}`, () => void store.reviewApprove(t.id).catch(() => {}), {
      hint: `Review · ${lanes.length ? `${lanes.join(", ")} lane` : t.title}`,
      shortcut: keyOf(km, "approve"),
      disabled: !store.canAct(),
      keywords: [t.title, "review"],
      icon: "circle-check",
      tone: "green",
    });
    command(
      `reject:${t.id}`,
      `Reject ${t.id} with comments`,
      () => {
        shell.open({ kind: "view", view: "board", project }, "pin");
        openTaskDrawer(t.id, { tab: "changes" });
      },
      { hint: t.title, shortcut: keyOf(km, "reject"), disabled: !store.canAct(), keywords: [t.title, "review"], icon: "circle-x", tone: "red" },
    );
  }
  // v6 F15: the board's rule: a task in approval (a reviewer lane waits) can be approved by the
  // user too; a task that went straight to done has nothing to approve.
  // The Inbox lists every task in approval under Reviews (BB-07): one Approve per task.
  const inReviews = new Set(reviews.map((r) => r.task!.id));
  for (const t of store.tasks().filter((x) => x.status === "approval" && !inReviews.has(x.id)))
    command(`approve:${t.id}`, `Approve ${t.id}`, () => void store.reviewApprove(t.id).catch(() => {}), {
      hint: `Waiting for a reviewer lane · ${t.title}`,
      disabled: !store.canAct(),
      keywords: [t.title, "review"],
      icon: "circle-check",
      tone: "green",
    });
  if (reviews.length > 0)
    command("review-queue", "Open review queue", () => shell.open({ kind: "view", view: "inbox" }, "pin"), {
      hint: `${reviews.length} waiting for you`,
      shortcut: keyOf(km, "views", 2),
      keywords: ["review", "inbox"],
      icon: "eye",
    });
  // Failed gates the user can retry (the task is in review, its leases released).
  for (const f of store.attentionIn("failed").filter((x) => x.kind === "failed" && x.task?.status === "review")) {
    const t = f.task!;
    command(`retry:${t.id}`, `Retry ${t.id}`, () => void store.taskRetry(t.id).catch(() => {}), {
      hint: `Gate failed · ${t.title}`,
      disabled: !store.canAct(),
      keywords: [t.title, "gate", "failed"],
      icon: "refresh",
      tone: "red",
    });
  }
  const next = store.attentionIn("needs-you").find((x) => x.agent);
  if (next)
    command("next-needing", "Next needs-you item", () => shell.open({ kind: "agent", name: next.agent!, pane: next.pane, project, machine }, "pin"), {
      hint: `${next.agent} ${next.verb}`,
      shortcut: keyOf(km, "next-needs-you"),
      icon: "circle-alert",
      tone: "amber",
    });
  const agents = agentOrder(store.liveAgentViews());
  // Views: no context line (v5 §9: the old muted "view" said nothing).
  for (const [v, label, key, icon] of VIEWS)
    command(`view:${v}`, label, () => shell.open({ kind: "view", view: v, project }, "pin"), { shortcut: key === null ? undefined : keyOf(km, "views", key), icon });
  command("shortcuts", "Keyboard Shortcuts", controller.openShortcuts, { shortcut: keyOf(km, "shortcuts"), icon: "keyboard" });
  command("sessions", "Switch Session or Project…", controller.openSessions, { icon: "chevrons-up-down" });
  // v6 F13 actions (after the views: the idle list keeps its first rows): talk to the lead or an
  // agent, stop one, add work.
  if (machine) {
    const lead = agents.find((a) => a.role === "lead");
    command(
      "new-task",
      "New task (to the lead)",
      () => {
        shell.open({ kind: "view", view: "board", project }, "pin");
        focusComposerSoon();
      },
      {
        hint: lead ? `${lead.name} plans it` : "No lead agent: the Board's New task form",
        shortcut: keyOf(km, "new-task"),
        disabled: !store.canAct(),
        keywords: ["add", "task", "plan", "goal"],
        icon: "plus",
      },
    );
    for (const a of agents) {
      command(
        `message:${a.name}`,
        `Message ${a.name}`,
        () => {
          shell.open({ kind: "agent", name: a.name, pane: a.pane, project, machine }, "pin");
          focusComposerSoon();
        },
        { hint: a.role ?? undefined, shortcut: a.role === "lead" ? keyOf(km, "message-lead") : undefined, disabled: !store.canAct(), keywords: ["prompt", "send", "talk"], icon: "message-square", searchOnly: a.role !== "lead" },
      );
    }
    for (const a of agents.filter((x) => x.state === "working" || x.state === "needs-you"))
      command(`stop:${a.name}`, `Stop ${a.name}`, () => void store.stopAgent(a.name).catch(() => {}), {
        hint: [a.task?.id, a.activity].filter(Boolean).join(" · ") || "Interrupts its turn",
        disabled: !store.canAct(),
        keywords: ["interrupt", "esc", "cancel"],
        icon: "square",
        searchOnly: true,
        tone: "red",
      });
  }
  for (const p of store.projects())
    command(`project:${p.name}`, `Switch to ${p.name}`, () => switchToProject(store, shell, p), {
      hint: p.path ? shortPath(p.path) : undefined,
      keywords: [p.path],
      icon: "folder",
    });
  for (const m of store.machines())
    command(`machine:${m.name}`, `Machine ${m.name}`, () => shell.open({ kind: "machine", name: m.name }, "pin"), {
      hint: m.name === machine ? store.conn().state : m.transport,
      icon: "server",
    });
  if (machine)
    command("new-shell", newShellLabel(store), () => void openNewShell({ store, shell }), {
      hint: "A plain shell in the project's root",
      disabled: !canNewShell(store),
      keywords: ["terminal", "shell", "open shell", "pane_split"],
      icon: "square-terminal",
    });
  if (machine) {
    command("reconnect", "Reconnect", () => void store.reconnect(), { icon: "refresh" });
    command("disconnect", "Disconnect", () => store.disconnect(), { icon: "x" });
  }
  for (const c of ctx.commands ?? []) command(c.id, c.label, c.run, { shortcut: c.shortcut });
  for (const c of menuCommands(ctx.menu ?? [])) command(`menu:${c.id}`, c.label, c.run, { shortcut: c.shortcut, disabled: c.disabled });

  // ---- Agents: sidebar order, ⌘1…⌘9 on the first nine; then plain shells.
  agents.forEach((a, i) => {
    out.push({
      id: `agent:${a.name}`,
      label: a.name,
      section: "Agents",
      mark: { kind: "harness", harness: a.harness },
      // v5 §9: task · what it is doing; a task-less agent shows its role.
      hint: [a.task?.id, a.activity].filter(Boolean).join(" · ") || [a.role, a.activity].filter(Boolean).join(" · ") || undefined,
      pill: AGENT_PILL[a.state],
      shortcut: i < AGENT_KEYS ? formatShortcut(`mod+${i + 1}`) : undefined,
      keywords: [a.role ?? "", a.harness, a.task?.title ?? ""],
      run: open({ kind: "agent", name: a.name, pane: a.pane, project, machine }),
    });
  });
  for (const p of shellPanes(store)) {
    // "shell 1" as in the sidebar (same item key, so the same tab); the title is the hint.
    const name = shellName(store, p.id);
    out.push({
      id: `pane:${p.id}`,
      label: name,
      section: "Agents",
      mark: { kind: "icon", icon: "square-terminal" },
      hint: shellSubtitle(p) ?? p.id,
      keywords: [p.id, "shell", p.title ?? "", p.cwd ?? ""],
      run: open({ kind: "agent", name, pane: p.id, project, machine }),
    });
  }

  // ---- Tasks: mono id, title, status pill; choosing one opens its drawer over the Board.
  for (const t of store.tasks()) {
    const spec = taskSpec(t.status);
    out.push({
      id: `task:${t.id}`,
      code: t.id,
      label: t.title,
      section: "Tasks",
      mark: { kind: "icon", icon: "kanban" },
      pill: taskPill(t.status),
      keywords: [t.assignee ?? "", spec.label],
      run: (mode) => {
        shell.open({ kind: "view", view: "board", project }, mode);
        openTaskDrawer(t.id);
      },
    });
  }

  // ---- Files.
  const leases = store.board()?.leases ?? [];
  for (const path of seenPaths(store)) {
    const task = leases.find((l) => l.glob === path)?.task;
    out.push({
      id: `file:${path}`,
      label: path,
      section: "Files",
      mark: { kind: "icon", icon: "file" },
      hint: task ? `in ${task}` : undefined,
      run: open({ kind: "view", view: "files", project }),
    });
  }
  return out;
}

/**
 * The lower-case text the query matches, per entry, built once per snapshot (v6 F13: the
 * palette filters on every keystroke in JS over this index, with no host call).
 */
const HAY = new WeakMap<PaletteEntry, string>();
function hayOf(e: PaletteEntry): string {
  let h = HAY.get(e);
  if (h === undefined) {
    h = [e.code ?? "", e.label, e.hint ?? "", e.pill?.label ?? "", ...(e.keywords ?? [])].join(" ").toLowerCase();
    HAY.set(e, h);
  }
  return h;
}

/** Whether every word of `q` (lower case) is in the entry's text. */
export function matches(e: PaletteEntry, q: string): boolean {
  if (!q) return true;
  const hay = hayOf(e);
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/**
 * How well `q` (lower case, it matches) names the entry: per word, 3 when the label (or the code)
 * starts with it or has it as a whole word, 2 when the label contains it, 0 when only the hint or
 * keywords do; plus 1 when the whole query is the label's last word ("Switch to koko").
 */
export function matchScore(e: PaletteEntry, q: string): number {
  const label = `${e.code ?? ""} ${e.label}`.toLowerCase().trim();
  const words = label.split(/[\s/·:_-]+/);
  let score = 0;
  for (const w of q.split(/\s+/)) {
    if (!w) continue;
    if (label.startsWith(w) || words.includes(w)) score += 3;
    else if (label.includes(w)) score += 2;
  }
  if (words[words.length - 1] === q) score += 1;
  return score;
}

/** Commands listed with no query and no prefix (the rest show as the user types). */
export const IDLE_COMMANDS = 8;

const RECENT = "recent|";

/**
 * What the palette lists for `query`, in group order (Commands, Agents, Tasks, Files). A leading
 * `>` `@` `#` `/` scopes it to one group; the rest filters by words. An empty query adds Recent
 * on top and lists only the first commands.
 */
export function visibleEntries(all: PaletteEntry[], query: string, recent: string[]): PaletteEntry[] {
  const pre = query[0] as Prefix | undefined;
  const scopedTo = pre && ">@#/".includes(pre) ? pre : null;
  const q = (scopedTo ? query.slice(1) : query).trim().toLowerCase();
  const shown = all.filter((e) => (!scopedTo || SECTION_PREFIX[e.section ?? ""] === scopedTo) && (q ? matches(e, q) : !e.searchOnly));
  const ordered = SECTIONS.flatMap((s) => {
    let rows = shown.filter((e) => e.section === s);
    // Best matches first within a group (stable): a word in the label beats one only in a hint or
    // a keyword ("koko" picks the project named KOKO, not one whose path is under ~/KOKO).
    if (q) {
      const score = new Map(rows.map((e) => [e, matchScore(e, q)]));
      rows = rows.slice().sort((a, b) => score.get(b)! - score.get(a)!);
    }
    return s === "Commands" && !scopedTo && !q ? rows.slice(0, IDLE_COMMANDS) : rows;
  });
  if (query !== "") return ordered;
  const byId = new Map(all.map((e) => [e.id, e]));
  const rec = recent
    .map((id) => byId.get(id))
    .filter((e): e is PaletteEntry => !!e)
    .map((e) => ({ ...e, id: RECENT + e.id, section: "Recent" }));
  return [...rec, ...ordered];
}

/** The entry id without the Recent marker. */
export const entryId = (id: string) => (id.startsWith(RECENT) ? id.slice(RECENT.length) : id);

/** Rows the palette renders at most (design/v6-PERF.md C1); the rest show as one "N more" row. */
export const MAX_ROWS = 50;
export const MORE_ID = "more|";

/**
 * `rows` cut to `max`, with a disabled "N more" row at the end that tells the user to type to
 * narrow them. Choosing it does nothing (its id is in no entry list).
 */
export function capRows(rows: PaletteEntry[], max = MAX_ROWS): PaletteEntry[] {
  if (rows.length <= max) return rows;
  const rest = rows.length - max;
  const last = rows[max - 1];
  return [
    ...rows.slice(0, max),
    {
      id: MORE_ID,
      label: `${rest} more`,
      hint: "keep typing to narrow",
      section: last.section,
      disabled: true,
      run: () => {},
    },
  ];
}

/** What a row draws, as a string: two lists with the same keys draw the same rows. */
function rowKey(e: PaletteRow): string {
  return JSON.stringify([e.id, e.label, e.section, e.hint, e.code, e.disabled, e.pill, e.status, e.shortcut, e.mark, e.destructive, e.keywords]);
}

/**
 * Whether two row lists draw the same (ignores `run`): the palette keeps the old list (and the
 * native list its rows) when a refresh changed nothing it shows.
 */
export function sameRows(a: readonly PaletteRow[], b: readonly PaletteRow[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && rowKey(a[i]) !== rowKey(b[i])) return false;
  return true;
}
