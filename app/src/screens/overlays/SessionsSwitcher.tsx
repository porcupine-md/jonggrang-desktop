// Sessions / projects switcher (§5.8 Open Project…, ctrl+b S): projects
// grouped by their session, then machines. Choosing a project scopes the board
// to it and opens its Board; choosing a machine connects and opens its page.
import { View } from "nsh";
import type { Project, Store } from "../../store";
import { CommandPalette, type PaletteItem } from "../../ui";
import type { ShellApi } from "../types";
import { projectName } from "./status";

export interface SessionsSwitcherProps {
  store: Store;
  shell: ShellApi;
  onClose: () => void;
}

export interface SwitchEntry extends PaletteItem {
  run: () => void;
}

/** The switcher's rows: one section per session (running ones first), then Machines. */
export function switchEntries(store: Store, shell: ShellApi): SwitchEntry[] {
  const current = projectName(store);
  const machine = store.conn().machine;
  const sessions = store.sessions()?.sessions ?? [];
  const bySession = new Map<string, Project[]>();
  for (const p of store.projects()) {
    const s = p.session ?? p.last_session ?? "no session";
    bySession.set(s, [...(bySession.get(s) ?? []), p]);
  }
  const order = [...new Set([...sessions.filter((s) => s.running).map((s) => s.name), ...bySession.keys(), ...sessions.map((s) => s.name)])];
  const out: SwitchEntry[] = [];
  for (const s of order) {
    const info = sessions.find((x) => x.name === s);
    const section = `Session ${s}${info?.default ? " (default)" : ""}${info && !info.running ? " · stopped" : ""}`;
    const list = bySession.get(s) ?? [];
    for (const p of list) {
      out.push({
        id: `project:${p.name}`,
        label: p.name,
        section,
        glyph: p.name === current ? "●" : p.running ? "▸" : "▹",
        glyphTone: p.name === current ? "accent" : p.running ? "ok" : "muted",
        hint: p.name === current ? "current" : p.running ? "running" : p.path,
        keywords: [p.path, s],
        run: () => {
          void store.setProject(p.name).catch(() => {});
          shell.open({ kind: "view", view: "board", project: p.name }, "pin");
        },
      });
    }
  }
  for (const m of store.machines()) {
    const here = m.name === machine;
    out.push({
      id: `machine:${m.name}`,
      label: m.name,
      section: "Machines",
      glyph: "⌂",
      glyphTone: here && store.online() ? "ok" : "muted",
      hint: here ? store.conn().state : "connect",
      run: () => {
        if (!here) void store.connect(m.name).catch(() => {});
        shell.open({ kind: "machine", name: m.name }, "pin");
      },
    });
  }
  return out;
}

export function SessionsSwitcher(props: SessionsSwitcherProps) {
  if (props.store.online()) void props.store.loadSessions().catch(() => {});
  const entries = () => switchEntries(props.store, props.shell);
  const select = (id: string) => {
    const e = entries().find((x) => x.id === id);
    props.onClose();
    e?.run();
  };
  return (
    <View testID="overlay-sessions" class="absolute inset-0 items-center bg-crust/40 pt-[20%]">
      <View class="w-[560px] max-w-full px-4">
        <CommandPalette
          testID="sessions"
          title="Switch session or project"
          items={entries()}
          onSelect={select}
          onCancel={props.onClose}
          placeholder="Project, session or machine"
          emptyText="no projects: pair or connect a machine"
          footer="↵ switch   esc close"
        />
      </View>
    </View>
  );
}
