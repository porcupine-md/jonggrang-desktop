// Cmd/Ctrl+K: Go to Anything (docs/design/README.md §5.7), over the window.
import { View } from "nsh";
import type { Store } from "../store";
import { itemKey, VIEW_GLYPHS, type NavItem, type ViewId } from "../screens";
import { BOARD_STATUS, CommandPalette, type PaletteItem } from "../ui";
import { agentEntries, currentProjectName } from "./status";
import { SHORTCUTS, shortcutLabel } from "./menu";

export interface PaletteProps {
  store: Store;
  open: (item: NavItem) => void;
  /** Extra commands (toggle sidebar, split…): id → run. */
  commands: { id: string; label: string; hint?: string; run: () => void }[];
  onClose: () => void;
}

const VIEWS: [ViewId, string][] = [
  ["inbox", "Inbox"],
  ["activity", "Activity"],
  ["board", "Board"],
  ["files", "Files"],
  ["memory", "Memory"],
  ["machines", "Machines"],
];

export function Palette(props: PaletteProps) {
  const targets = (): Map<string, NavItem> => {
    const m = new Map<string, NavItem>();
    const machine = props.store.conn().machine;
    const project = currentProjectName(props.store);
    for (const a of agentEntries(props.store)) {
      const item: NavItem = { kind: "agent", name: a.name, pane: a.pane?.id ?? null, project, machine };
      m.set(itemKey(item), item);
    }
    for (const [v] of VIEWS) m.set(`view:${v}`, { kind: "view", view: v });
    for (const mc of props.store.machines()) m.set(`machine:${mc.name}`, { kind: "machine", name: mc.name });
    for (const p of props.store.projects()) {
      const item: NavItem = { kind: "project", name: p.name, machine };
      m.set(itemKey(item), item);
    }
    return m;
  };

  const items = (): PaletteItem[] => {
    const out: PaletteItem[] = [];
    for (const a of agentEntries(props.store)) {
      const spec = BOARD_STATUS[a.status];
      out.push({
        id: itemKey({ kind: "agent", name: a.name, pane: a.pane?.id ?? null, project: currentProjectName(props.store), machine: props.store.conn().machine }),
        label: a.name,
        section: "Agents",
        glyph: spec.glyph,
        glyphTone: spec.tone,
        keywords: [a.role ?? "", spec.label],
      });
    }
    VIEWS.forEach(([v, label], i) =>
      out.push({ id: `view:${v}`, label, section: "Views", glyph: VIEW_GLYPHS[v], hint: i < 5 ? shortcutLabel(SHORTCUTS.view(i + 1)) : undefined }),
    );
    for (const m of props.store.machines()) out.push({ id: `machine:${m.name}`, label: m.name, section: "Machines", glyph: "⌂" });
    for (const p of props.store.projects())
      out.push({ id: itemKey({ kind: "project", name: p.name, machine: props.store.conn().machine }), label: p.name, section: "Projects", glyph: "▸" });
    for (const c of props.commands) out.push({ id: `cmd:${c.id}`, label: c.label, section: "Commands", hint: c.hint });
    return out;
  };

  const select = (id: string) => {
    props.onClose();
    if (id.startsWith("cmd:")) {
      props.commands.find((c) => `cmd:${c.id}` === id)?.run();
      return;
    }
    const item = targets().get(id);
    if (item) props.open(item);
  };

  return (
    <View testID="palette-layer" class="absolute inset-0 items-center bg-crust/40 pt-20">
      <View class="w-[560px] max-w-full px-4">
        <CommandPalette testID="palette" items={items()} onSelect={select} onCancel={props.onClose} placeholder="Search or run…" />
      </View>
    </View>
  );
}
