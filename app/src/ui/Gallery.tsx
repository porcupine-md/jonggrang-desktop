// Every UI kit component, for review in dark and light (and for ui.test.tsx).
import type { JSX } from "nsh";
import { colorScheme, setColorScheme, signal, Scroll, Text, View } from "nsh";
import { Badge, Button, EmptyState, IconButton, SegmentedControl } from "./Controls";
import { HintBar, PaneFrame, SidebarAgentRow, SidebarGroupHeader, SidebarSection, SidebarSpaceRow, TabBar } from "./Chrome";
import { KeyBar } from "./KeyBar";
import { Inspector, SourceListHeader, SourceListItem, Toolbar } from "./Desktop";
import { ContextMeter, Mono, StatusDot, StatusGlyph, TaskGlyph } from "./Mono";
import { BottomSheet, CommandPalette, ContextMenu, Menu, Toast, ToastHost } from "./Overlays";
import { TaskCard, TaskRow } from "./Tasks";
import { type AgentStatus, type TaskStatus, TASK_STATUS, harnessTone } from "./tokens";

const AGENT_STATES: AgentStatus[] = ["working", "blocked", "needs-you", "done", "idle", "unknown"];

function Section(props: { title: string; children?: JSX.Element }) {
  return (
    <View class="flex-col gap-2 border-b border-border py-3">
      <Mono size="xs" tone="muted" bold>{props.title.toUpperCase()}</Mono>
      {props.children}
    </View>
  );
}

export function Gallery() {
  const log = signal("");
  const act = (s: string) => log.set(s);
  const tab = signal("agents");
  const seg = signal("tasks");
  const space = signal("proj");
  const sheet = signal(false);
  const sort = signal<"grouped" | "priority">("grouped");

  return (
    <View testID="gallery" class="flex-1 flex-col bg-background">
      <View class="h-10 flex-row items-center gap-2 border-b border-border bg-card px-3">
        <Mono bold tone="accent" class="flex-1">UI kit</Mono>
        <Text testID="last-action" class="font-mono text-[11px] text-muted-foreground">{log()}</Text>
        <Button
          testID="scheme-toggle"
          size="sm"
          label={colorScheme() === "dark" ? "light" : "dark"}
          onPress={() => setColorScheme(colorScheme() === "dark" ? "light" : "dark")}
        />
      </View>
      <Scroll class="flex-1">
        <View class="flex-col px-3">
          <Section title="Status">
            <View class="flex-row flex-wrap gap-3">
              <Each of={AGENT_STATES}>{(s) => <StatusDot testID={`dot-${s()}`} status={s()} />}</Each>
            </View>
            <View class="flex-row flex-wrap gap-3">
              <Each of={AGENT_STATES}>{(s) => <StatusDot status={s()} variant="board" />}</Each>
            </View>
            <View class="flex-row flex-wrap gap-2">
              <Each of={Object.keys(TASK_STATUS) as TaskStatus[]}>{(s) => <TaskGlyph status={s()} />}</Each>
              <StatusGlyph status="blocked" variant="tab" />
              <ContextMeter testID="meter" used={0.38} />
              <ContextMeter used={0.72} />
              <ContextMeter used={0.91} />
            </View>
          </Section>

          <Section title="Badges and buttons">
            <View class="flex-row flex-wrap items-center gap-2">
              <Badge label="claude" tone={harnessTone("claude")} />
              <Badge label="pi" tone={harnessTone("pi")} />
              <Badge label="read-only" tone="warn" variant="outline" />
              <Badge label="2" tone="error" variant="solid" />
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Button testID="btn-primary" label="save" keyHint="↵" variant="primary" onPress={() => act("save")} />
              <Button label="Retry" onPress={() => act("retry")} />
              <Button label="cancel" keyHint="esc" variant="outline" />
              <Button label="ghost" variant="ghost" />
              <Button testID="btn-destructive" label="confirm" variant="destructive" onPress={() => act("confirm")} />
              <Button testID="btn-disabled" label="disabled" disabled onPress={() => act("disabled")} />
              <IconButton testID="icon-more" icon="⋯" label="more" onPress={() => act("more")} />
              <IconButton icon="+" label="add" size="lg" />
            </View>
            <SegmentedControl
              testID="seg"
              segments={[
                { id: "tasks", label: "Tasks" },
                { id: "agents", label: "Agents" },
                { id: "leases", label: "Leases" },
                { id: "memory", label: "Memory", badge: 3, badgeTone: "review" },
              ]}
              value={seg()}
              onChange={(id) => {
                seg.set(id);
                act(`seg:${id}`);
              }}
            />
          </Section>

          <Section title="Desktop (native)">
            <Toolbar testID="toolbar" title="worker-1" subtitle="mbp · proj" trailing={<IconButton testID="toolbar-search" icon="⌕" label="Search (Cmd+K)" onPress={() => act("search")} />} />
            <View class="h-64 flex-row">
              <View testID="sourcelist" class="w-56 flex-col bg-sidebar py-1">
                <SourceListHeader label="Inbox" />
                <SourceListItem testID="src-inbox" icon="⬤" label="Inbox" count={2} countTone="error" selected={space() === "inbox"} onPress={() => { space.set("inbox"); act("src:inbox"); }} />
                <SourceListHeader label="Machines" />
                <SourceListItem testID="src-mbp" icon="⌂" label="mbp" expanded onToggle={() => act("src:toggle")} />
                <SourceListItem label="proj" icon="▤" depth={1} expanded />
                <SourceListItem testID="src-w1" label="worker-1" status="needs-you" depth={2} unread detail="allow edit?" onPress={() => act("src:worker-1")} />
              </View>
              <Inspector
                testID="inspector"
                title="worker-1"
                subtitle="claude · t1"
                sections={[{ title: "Agent", fields: [{ label: "status", value: "● needs you", tone: "error" }, { label: "task", value: "t1" }] }]}
                footer={<Button label="Restart" size="sm" />}
              />
            </View>
          </Section>

          <Section title="Sidebar (terminal style)">
            <View testID="sidebar-demo" class="w-52 flex-col bg-sidebar py-1">
              <SidebarSection title="spaces">
                <SidebarSpaceRow testID="space-proj" name="jonggrang:proj" status="working" branch="main" ahead={2} expanded team="5/6 done · 1 approval" focused={space() === "proj"} onPress={() => { space.set("proj"); act("space:proj"); }} onToggle={() => act("toggle")} />
                <SidebarSpaceRow name="proj" branch="fix-login" tree="mid" status="blocked" />
                <SidebarSpaceRow name="proj" branch="docs" tree="last" status="idle" />
                <SidebarSpaceRow testID="space-scratch" name="scratch" status="idle" unread focused={space() === "scratch"} onPress={() => { space.set("scratch"); act("space:scratch"); }} />
              </SidebarSection>
              <SidebarSection testID="agents-section" title="agents" rule action={sort()} onAction={() => { sort.set(sort() === "grouped" ? "priority" : "grouped"); act(`sort:${sort()}`); }}>
                <SidebarGroupHeader label="jonggrang:proj" />
                <SidebarAgentRow testID="agent-w1" name="worker-1" status="blocked" location="worker-1 · claude · t1" unread onPress={() => act("agent:worker-1")} />
                <SidebarAgentRow name="worker-2" status="working" location="proj · agents" focused context={0.64} />
                <SidebarAgentRow name="board" status="idle" />
              </SidebarSection>
            </View>
          </Section>

          <Section title="Tabs, panes, hint bar">
            <TabBar
              testID="tabbar"
              tabs={[
                { id: "agents", label: "agents", status: "working" },
                { id: "review", label: "review", status: "blocked" },
                { id: "shell", label: "shell", status: "idle", generated: true },
                { id: "done", label: "done", status: "done", zoomed: true },
              ]}
              selected={tab()}
              onSelect={(id) => {
                tab.set(id);
                act(`tab:${id}`);
              }}
              onAdd={() => act("tab:add")}
              right="mbp 12:04"
            />
            <View class="h-32 flex-row">
              <PaneFrame testID="pane-1" title="worker-1 · claude · t1" status="blocked" focused>
                <Mono class="p-1">{"> Allow edit to src/lib.rs? (y/n)"}</Mono>
              </PaneFrame>
              <PaneFrame title="build" status="unknown">
                <Mono class="p-1">$ make</Mono>
              </PaneFrame>
            </View>
            <HintBar testID="hintbar" mode="NORMAL" counts={{ agents: 3, working: 1, idle: 1, blocked: 1 }} panes="3 panes · tab 1/3" version="0.1.0" />
            <HintBar mode="PREFIX" counts={{ agents: 3, working: 1, done: 1 }} narrow />
          </Section>

          <Section title="Tasks">
            <View class="flex-col">
              <TaskRow testID="task-t2" id="t2" title="GET /todos endpoint" status="running" assignee="worker-1" deps={[{ id: "t1", status: "done" }]} selected onPress={() => act("task:t2")} />
              <TaskRow id="t4" title="Validation errors" status="review" deps={[{ id: "t1", status: "done" }, { id: "t3", status: "blocked" }]} prefix="⏳t3" />
              <TaskRow id="t7" title="OpenAPI schema" status="approval" assignee="worker-2" chevron />
            </View>
            <TaskCard
              testID="task-card"
              id="t7"
              title="OpenAPI schema"
              status="approval"
              assignee="worker-2"
              age="2m ago"
              meta={[{ label: "gate", value: "cargo test t7" }, { label: "paths", value: "src/t7/**" }]}
              goal="Write the OpenAPI schema for the todo API."
              footer={
                <>
                  <Button testID="card-reject" label="Reject…" variant="outline" size="sm" onPress={() => act("reject")} />
                  <Button testID="card-approve" label="Approve" variant="primary" size="sm" onPress={() => act("approve")} />
                </>
              }
            />
          </Section>

          <Section title="Menus and palette">
            <View class="flex-row gap-2">
              <Menu
                testID="menu"
                trigger={<Button testID="menu-trigger" label="menu" size="sm" />}
                items={[
                  { id: "settings", label: "settings" },
                  { id: "keybinds", label: "keybinds" },
                  { id: "detach", label: "detach", separator: true, destructive: true },
                ]}
                onSelect={(id) => act(`menu:${id}`)}
              />
              <ContextMenu
                testID="ctx"
                items={[
                  { id: "rename", label: "Rename pane" },
                  { id: "zoom", label: "Zoom" },
                  { id: "close", label: "Close pane", destructive: true },
                ]}
                onSelect={(id) => act(`ctx:${id}`)}
              >
                <View testID="ctx-target" class="h-6 justify-center rounded-sm border border-border px-2">
                  <Mono size="xs" tone="muted">right-click me</Mono>
                </View>
              </ContextMenu>
              <Button testID="sheet-open" label="sheet" size="sm" onPress={() => sheet.set(true)} />
            </View>
            <View class="h-60">
              <CommandPalette
                testID="palette"
                title="Go to"
                placeholder="/ search agents and terminals"
                footer="↑↓ move  ↵ open  esc cancel"
                items={[
                  { id: "w1", label: "worker-1", section: "agents", glyph: "●", glyphTone: "error" },
                  { id: "w2", label: "worker-2", section: "agents", glyph: "◐", glyphTone: "warn" },
                  { id: "build", label: "build", section: "terminals", glyph: "·", hint: "ctrl+b 3" },
                ]}
                onSelect={(id) => act(`palette:${id}`)}
              />
            </View>
          </Section>

          <Section title="Mobile">
            <KeyBar testID="keybar" onKey={(k) => act(`key:${k}`)} />
            <EmptyState testID="empty" glyph="○" title="No agents yet" message="Pair a machine to see its agents." actionLabel="Pair a machine" onAction={() => act("pair")} />
          </Section>
        </View>
      </Scroll>
      <ToastHost>
        <Toast testID="toast" title="worker-3 needs you" message="allow rm -rf build/?" tone="error" glyph="●" />
      </ToastHost>
      <BottomSheet testID="sheet" open={sheet()} onClose={() => sheet.set(false)} title="Prompt worker-1" footer={<Button testID="sheet-close" label="Close" onPress={() => sheet.set(false)} />}>
        <Text testID="sheet-body" class="text-[15px] text-foreground">Multi-line text…</Text>
      </BottomSheet>
    </View>
  );
}
