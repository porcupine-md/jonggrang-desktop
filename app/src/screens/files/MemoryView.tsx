// Memory browser (docs/design/README.md §5.5): `memory_search {query, path}`
// list, `memory_get {id}` detail. Read-only: agents write memory.
import { computed, signal, Scroll, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";
import { Badge, Button, EmptyState, IconButton, Mono, SegmentedControl, TEXT_SIZE, TONE_TEXT } from "../../ui";
import { itemLabel, type ScreenProps } from "../types";
import { MEMORY_KINDS, memoryKindSpec, toMemoryNode, toMemoryNodes, type MemoryNode } from "./model";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LIMIT = 100;

function KindGlyph(props: { kind: string }) {
  const spec = () => memoryKindSpec(props.kind);
  return <Text class={`w-4 font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[spec().tone]}`}>{spec().glyph}</Text>;
}

export function MemoryScreen(props: ScreenProps) {
  const store = props.store;
  const mobile = () => props.shell.layout() === "mobile";

  const query = signal("");
  const path = signal("");
  const kind = signal<string>("all");
  const nodes = signal<MemoryNode[]>([]);
  const loaded = signal(false);
  const error = signal<string | null>(null);
  let gen = 0;

  const search = async () => {
    const g = ++gen;
    try {
      const v = await store.memorySearch(query().trim() || undefined, path().trim() || undefined, LIMIT);
      if (g !== gen) return;
      nodes.set(toMemoryNodes(v));
      error.set(null);
    } catch (e) {
      if (g === gen) error.set(message(e));
    }
    if (g === gen) loaded.set(true);
  };
  void search();

  const shown = computed(() => (kind() === "all" ? nodes() : nodes().filter((n) => n.kind === kind())));

  // --- detail ---
  const selected = signal<string | null>(null);
  const detail = signal<MemoryNode | null>(null);
  const detailError = signal<string | null>(null);
  let detailGen = 0;
  const open = async (id: string) => {
    selected.set(id);
    detailError.set(null);
    detail.set(nodes().find((n) => n.id === id) ?? null);
    const g = ++detailGen;
    try {
      const n = toMemoryNode(await store.memoryGet(id));
      if (g === detailGen && n) detail.set(n);
    } catch (e) {
      if (g === detailGen) detailError.set(message(e));
    }
  };

  const project = () => (props.item.kind === "view" ? props.item.project : null) ?? store.currentProject() ?? null;

  const list = (
    <Scroll testID="memory-list" class={mobile() ? "flex-1" : "w-[360px] border-r border-border"}>
      <Each of={shown()}>
        {(n) => (
          <View
            testID={`memory-row-${n().id}`}
            role="button"
            accessibilityLabel={n().title}
            onPress={() => void open(n().id)}
            class={`flex-row items-center gap-2 px-3 h-7 hover:bg-accent ${selected() === n().id ? "bg-accent" : ""}`}
          >
            <KindGlyph kind={n().kind} />
            <Mono size="sm" truncate class="flex-1">{n().title}</Mono>
          </View>
        )}
      </Each>
      <If when={loaded() && shown().length === 0 && !error()}>
        <View testID="memory-empty" class="p-3">
          <Mono size="sm" tone="muted">No memory nodes match.</Mono>
        </View>
      </If>
      <If when={error()}>
        <View testID="memory-error" class="p-3">
          <Mono size="sm" tone="error">{error() ?? ""}</Mono>
        </View>
      </If>
    </Scroll>
  );

  const field = (label: string, body: JSX.Element) => (
    <View class="flex-row gap-3">
      <Mono size="xs" tone="muted" class="w-12">{label}</Mono>
      <View class="flex-1 flex-row flex-wrap gap-1.5">{body}</View>
    </View>
  );

  const detailPane = (
    <View testID="memory-detail" class="flex-1 flex-col">
      <If when={detail()} else={<EmptyState testID="memory-detail-empty" glyph="◆" title="No node selected" message="Pick a node to read it." />}>
        <Scroll class="flex-1" contentClass="p-4 gap-3">
          <View class="flex-row items-center gap-2">
            <If when={mobile()}>
              <IconButton testID="memory-back" icon="‹" label="Back" size="sm" onPress={() => selected.set(null)} />
            </If>
            <KindGlyph kind={detail()?.kind ?? ""} />
            <Mono size="xs" tone={memoryKindSpec(detail()?.kind ?? "").tone}>{detail()?.kind ?? ""}</Mono>
            <Mono size="xs" tone="muted">{`· ${detail()?.id ?? ""}`}</Mono>
          </View>
          <Mono testID="memory-detail-title" size="base" bold>{detail()?.title ?? ""}</Mono>
          <Mono testID="memory-detail-body" size="sm" tone="subtext">{detail()?.body ?? ""}</Mono>
          <If when={(detail()?.about.length ?? 0) > 0}>
            {field(
              "about",
              <Each of={detail()?.about ?? []}>
                {(g) => (
                  <View
                    testID={`memory-about-${g()}`}
                    role="button"
                    accessibilityLabel={`Show ${g()} in Files`}
                    onPress={() => props.shell.open({ kind: "view", view: "files", project: project() })}
                  >
                    <Badge label={g()} tone="info" variant="outline" />
                  </View>
                )}
              </Each>,
            )}
          </If>
          <If when={(detail()?.links.length ?? 0) > 0}>
            {field(
              "links",
              <Each of={detail()?.links ?? []}>
                {(l) => (
                  <View testID={`memory-link-${l()}`} role="button" accessibilityLabel={`Open ${l()}`} onPress={() => void open(l())}>
                    <Badge label={nodes().find((n) => n.id === l())?.title ?? l()} tone="accent" variant="outline" />
                  </View>
                )}
              </Each>,
            )}
          </If>
          <If when={detail()?.task || detail()?.agent}>
            {field(
              "from",
              <Mono size="xs" tone="muted">
                {[detail()?.task ? `task ${detail()!.task}` : null, detail()?.agent, detail()?.created?.slice(0, 10)].filter(Boolean).join(" · ")}
              </Mono>,
            )}
          </If>
          <If when={detailError()}>
            <Mono size="xs" tone="error">{detailError() ?? ""}</Mono>
          </If>
        </Scroll>
      </If>
    </View>
  );

  return (
    <View testID="screen-memory" class="flex-1 flex-col bg-background">
      <View testID="memory-header" class="flex-row flex-wrap items-center gap-2 px-3 py-2 border-b border-border">
        <Mono size="sm" bold>{project() ? `Memory · ${project()}` : itemLabel(props.item)}</Mono>
        <Input
          testID="memory-query"
          class={`flex-1 min-w-40 h-7 px-2 rounded-sm bg-muted font-mono ${TEXT_SIZE.sm} text-foreground`}
          placeholder="⌕ Search memory…"
          value={query()}
          onChange={(e) => query.set(e.value)}
          onSubmit={() => void search()}
          autoCapitalize="none"
        />
        <Input
          testID="memory-path"
          class={`w-40 h-7 px-2 rounded-sm bg-muted font-mono ${TEXT_SIZE.sm} text-foreground`}
          placeholder="Path: src/**"
          value={path()}
          onChange={(e) => path.set(e.value)}
          onSubmit={() => void search()}
          autoCapitalize="none"
        />
        <Button testID="memory-search" label="Search" size="sm" variant="outline" onPress={() => void search()} />
      </View>
      <View class="flex-row px-3 py-1.5 border-b border-border">
        <SegmentedControl
          testID="memory-kind"
          label="Kind"
          value={kind()}
          onChange={(id) => kind.set(id)}
          segments={[{ id: "all", label: "All" }, ...MEMORY_KINDS.map((k) => ({ id: k, label: `${memoryKindSpec(k).glyph} ${k}` }))]}
        />
      </View>
      <View class="flex-1 flex-row">
        <If when={!mobile() || !selected()}>{list}</If>
        <If when={!mobile() || selected()}>{detailPane}</If>
      </View>
    </View>
  );
}
