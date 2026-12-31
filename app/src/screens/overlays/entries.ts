// Go to Anything (§5.7, §6.7): every palette entry with what choosing it does.
// Agents, shells, tasks, files (paths the board has seen), projects, machines,
// views, memory and commands (the shell's menu, with shortcuts, and the
// overlays' own). Pure over the store: no UI.
import type { MenuItem } from "nsh/desktop";
import type { Store } from "../../store";
import { BOARD_STATUS, TASK_STATUS, type PaletteItem, type TaskStatus } from "../../ui";
import { VIEW_GLYPHS, type NavItem, type OpenMode, type ShellApi, type ViewId } from "../types";
import type { OverlayController, Prefix } from "./controller";
import { formatShortcut, menuCommands } from "./keymap";
import { agentRows, needsYou, projectName, shellPanes } from "./status";

/** A command the shell adds to the palette (toggle sidebar, split…). */
export interface PaletteCommand {
  id: string;
  label: string;
  /** Raw binding (`mod+d`) or a display hint. */
  shortcut?: string;
  run: () => void;
}

export interface PaletteEntry extends PaletteItem {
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
}

export const SECTION_PREFIX: Record<string, Prefix> = {
  "Needs you": "@",
  Agents: "@",
  Shells: "@",
  Tasks: "#",
  Files: "/",
  Memory: "?",
  Commands: ">",
  Views: ">",
};

const VIEWS: [ViewId, string][] = [
  ["inbox", "Inbox"],
  ["activity", "Activity"],
  ["board", "Board"],
  ["files", "Files"],
  ["memory", "Memory"],
  ["machines", "Machines"],
];

const taskSpec = (s?: string | null) => TASK_STATUS[(s ?? "queued") as TaskStatus] ?? TASK_STATUS.queued;

/** Paths the board has seen: leases and the open task's paths (no file listing in the API). */
export function seenPaths(store: Store): string[] {
  const set = new Set<string>();
  for (const l of store.board()?.leases ?? []) set.add(l.glob);
  for (const p of store.taskDetail()?.paths ?? []) set.add(p);
  return [...set].sort();
}

/** Every entry, sectioned, before the query filters it. */
export function paletteEntries(ctx: EntryContext): PaletteEntry[] {
  const { store, shell, controller } = ctx;
  const out: PaletteEntry[] = [];
  const machine = store.conn().machine;
  const project = projectName(store);
  const open = (item: NavItem) => (mode: OpenMode) => shell.open(item, mode);

  // Agents: needing you first.
  for (const a of [...agentRows(store)].sort((x, y) => Number(needsYou(y.status)) - Number(needsYou(x.status)))) {
    const spec = BOARD_STATUS[a.status];
    const item: NavItem = { kind: "agent", name: a.name, pane: a.pane?.id ?? null, project, machine };
    out.push({
      id: `agent:${a.name}`,
      label: a.name,
      section: needsYou(a.status) ? "Needs you" : "Agents",
      glyph: spec.glyph,
      glyphTone: spec.tone,
      hint: [project, spec.label].filter(Boolean).join(" · "),
      keywords: [a.role ?? "", a.kind ?? "", spec.label],
      run: open(item),
    });
  }
  for (const p of shellPanes(store)) {
    const name = p.title || p.id;
    out.push({
      id: `pane:${p.id}`,
      label: name,
      section: "Shells",
      glyph: "$",
      glyphTone: "muted",
      hint: p.cwd ?? p.id,
      keywords: [p.id, p.cwd ?? ""],
      run: open({ kind: "agent", name, pane: p.id, project: p.project ?? null, machine }),
    });
  }
  for (const t of store.tasks()) {
    const spec = taskSpec(t.status);
    out.push({
      id: `task:${t.id}`,
      label: `${t.id} ${t.title}`,
      section: "Tasks",
      glyph: spec.glyph,
      glyphTone: spec.tone,
      hint: t.assignee ? `${spec.label} · ${t.assignee}` : spec.label,
      keywords: [t.assignee ?? "", spec.label],
      run: (mode) => {
        shell.open({ kind: "view", view: "board", project }, mode);
        void store.openTask(t.id).catch(() => {});
      },
    });
  }
  for (const path of seenPaths(store)) {
    out.push({ id: `file:${path}`, label: path, section: "Files", glyph: "▤", glyphTone: "muted", run: open({ kind: "view", view: "files", project }) });
  }
  for (const p of store.projects()) {
    out.push({
      id: `project:${p.name}`,
      label: p.name,
      section: "Projects",
      glyph: p.running ? "▸" : "▹",
      glyphTone: p.running ? "ok" : "muted",
      hint: p.session ? `session ${p.session}` : undefined,
      keywords: [p.path],
      run: open({ kind: "project", name: p.name, machine }),
    });
  }
  for (const m of store.machines()) {
    out.push({
      id: `machine:${m.name}`,
      label: m.name,
      section: "Machines",
      glyph: "⌂",
      glyphTone: m.name === machine && store.online() ? "ok" : "muted",
      hint: m.name === machine ? store.conn().state : m.transport,
      run: open({ kind: "machine", name: m.name }),
    });
  }
  if (store.online()) {
    out.push({
      id: "memory:search",
      label: "Search Memory…",
      section: "Memory",
      glyph: VIEW_GLYPHS.memory,
      glyphTone: "accent",
      run: open({ kind: "view", view: "memory", project }),
    });
  }
  for (const [v, label] of VIEWS) {
    out.push({ id: `view:${v}`, label, section: "Views", glyph: VIEW_GLYPHS[v], glyphTone: "muted", run: open({ kind: "view", view: v }) });
  }

  // Commands: the overlays' own, the shell's extras, then every menu command.
  const labels = new Set<string>(VIEWS.map(([, l]) => l));
  const command = (id: string, label: string, run: () => void, shortcut?: string, disabled = false) => {
    if (labels.has(label)) return;
    labels.add(label);
    out.push({
      id: `cmd:${id}`,
      label,
      section: "Commands",
      hint: shortcut ? (shortcut.includes("+") ? formatShortcut(shortcut) : shortcut) : undefined,
      disabled,
      run: () => run(),
    });
  };
  command("sessions", "Switch Session or Project…", controller.openSessions);
  command("shortcuts", "Keyboard Shortcuts", controller.openShortcuts);
  const next = agentRows(store).find((a) => needsYou(a.status));
  if (next)
    command("next-needing", "Next Needing You", () =>
      shell.open({ kind: "agent", name: next.name, pane: next.pane?.id ?? null, project, machine }, "pin"),
    );
  if (machine) {
    command("reconnect", "Reconnect", () => void store.reconnect());
    command("disconnect", "Disconnect", () => store.disconnect());
  }
  for (const c of ctx.commands ?? []) command(c.id, c.label, c.run, c.shortcut);
  for (const c of menuCommands(ctx.menu ?? [])) command(`menu:${c.id}`, c.label, c.run, c.shortcut, c.disabled);

  // Every entry answers its prefix: "@wor" matches "@worker-1".
  for (const e of out) {
    const pre = SECTION_PREFIX[e.section ?? ""];
    if (pre) e.keywords = [...(e.keywords ?? []), `${pre}${e.label}`];
  }
  return out;
}

const RECENT = "recent|";

/** What the palette lists for `query`: the prefix scopes the sections; empty adds Recent. */
export function visibleEntries(all: PaletteEntry[], query: string, recent: string[]): PaletteEntry[] {
  const pre = query[0] as Prefix | undefined;
  const scoped = pre && "@#/>?".includes(pre) ? all.filter((e) => SECTION_PREFIX[e.section ?? ""] === pre) : all;
  if (query.trim() !== "") return scoped;
  const byId = new Map(all.map((e) => [e.id, e]));
  const rec = recent
    .map((id) => byId.get(id))
    .filter((e): e is PaletteEntry => !!e)
    .map((e) => ({ ...e, id: RECENT + e.id, section: "Recent" }));
  return [...rec, ...scoped];
}

/** The entry id without the Recent marker. */
export const entryId = (id: string) => (id.startsWith(RECENT) ? id.slice(RECENT.length) : id);
