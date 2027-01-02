// The v3 ui kit on one page (compare with design/previews/v3/system-components.png):
// screenshots and ui.test.tsx open it through kit.entry.tsx.
import type { JSX } from "nsh";
import { colorScheme, setColorScheme, signal, Scroll, Text, View } from "nsh";
import {
  ActionButton,
  AgentRow,
  Banner,
  CardSheet,
  CheckStrip,
  checkSteps,
  GroupedList,
  GroupedRow,
  HarnessIcon,
  KeyCapsule,
  KeyChip,
  Label,
  LetterAvatar,
  Pill,
  ProjectRow,
  RoundButton,
  SidebarGroup,
  SidebarRow,
  Spinner,
  StatePill,
  type PillState,
  StatusIndicator,
  TabChip,
} from "./Kit";
import { Icon, ICON_NAMES } from "./Icons";
import { IconButton } from "./Controls";
import { type V3Status, resolveAgentStatus, v3Status } from "./tokens";

const STATES: V3Status[] = ["working", "done", "needs-you", "failed", "idle"];
const PILL_STATES: PillState[] = ["needs-you", "failed", "blocked", "working", "idle", "done"];

function Section(props: { title: string; children?: JSX.Element }) {
  return (
    <View class="flex-col gap-2 py-3">
      <Label size="xs" tone="faint">{props.title.toUpperCase()}</Label>
      {props.children}
    </View>
  );
}

export function KitGallery() {
  const log = signal("");
  const act = (s: string) => log.set(s);
  const tab = signal("worker-1");
  const row = signal("worker-3");
  const nav = signal("inbox");
  const sheet = signal(false);
  const ctrl = signal(false);

  return (
    <View testID="kit" class="flex-1 flex-col bg-background">
      <View class="h-10 flex-row items-center gap-2 border-b border-hairline px-4">
        <Label class="flex-1" size="lg" tone="strong">v3 Components</Label>
        <Text testID="kit-last" class="font-mono text-[11px] text-muted-foreground">{log()}</Text>
        <ActionButton
          testID="kit-scheme"
          size="sm"
          label={colorScheme() === "dark" ? "Light" : "Dark"}
          onPress={() => setColorScheme(colorScheme() === "dark" ? "light" : "dark")}
        />
      </View>
      <Scroll class="flex-1">
        <View class="flex-col px-4">
          <Section title="Type">
            <Label size="title" tone="strong">Inbox</Label>
            <Label size="xl" tone="strong">Needs you</Label>
            <Label size="lg" tone="strong">jonggrang-desktop</Label>
            <Label>worker-2 · session-store · 4m</Label>
            <Label size="sm" tone="muted">main · 3 agents</Label>
            <Text class="font-mono text-[13px] leading-[18px] text-foreground">$ cargo test --locked</Text>
          </Section>

          <Section title="Status">
            <View class="flex-row items-center gap-4">
              <Each of={STATES}>{(s) => <StatusIndicator testID={`st-${s()}`} status={s()} />}</Each>
            </View>
            <View testID="st-resolved" class="flex-row items-center gap-2">
              <Label size="sm" tone="muted">resolver (permission, working) →</Label>
              <StatusIndicator testID="st-res" status={v3Status(resolveAgentStatus("permission", "working"))} />
            </View>
            <View class="flex-row items-center gap-2">
              <Pill testID="pill-count" label="3" tone="red" />
              <Pill label="read-only" />
              <Pill label="lite" tone="blue" />
              <LetterAvatar testID="avatar-j" name="jonggrang-desktop" />
              <LetterAvatar name="pitaloka" size={20} />
              <LetterAvatar name="api" size={28} />
              <HarnessIcon testID="harness-claude" harness="claude" />
              <HarnessIcon harness="pi" />
              <HarnessIcon harness="codex" size={20} />
              <HarnessIcon testID="harness-pi-28" harness="pi" size={28} />
              <HarnessIcon testID="harness-gemini" harness="gemini" size={20} />
              <HarnessIcon testID="harness-none" harness="" name="api-worker" size={28} />
              <LetterAvatar testID="avatar-app" name="app" size={20} />
            </View>
          </Section>

          <Section title="Icons">
            <View testID="icons" class="flex-row flex-wrap items-center gap-3">
              <Each of={ICON_NAMES}>{(n) => <Icon testID={`icon-${n()}`} name={n()} label={n()} size={16} tone="text" />}</Each>
            </View>
            <View class="flex-row items-center gap-2">
              <IconButton testID="ib-search" icon="search" label="Search" />
              <IconButton testID="ib-glyph" icon="⌕" label="Search glyph" />
              <IconButton testID="ib-text" icon="Aa" label="Text glyph" />
            </View>
          </Section>

          <Section title="Pills, spinner, checks, keys">
            <View testID="state-pills" class="flex-row items-center gap-2">
              <Each of={PILL_STATES}>{(s) => <StatePill testID={`sp-${s()}`} state={s()} />}</Each>
            </View>
            <View class="flex-row items-center gap-3">
              <Spinner testID="spinner" />
              <Spinner testID="spinner-14" size={14} />
              <Spinner size={16} tone="muted" />
              <Label size="sm" tone="muted">Working · 63 s · 11.4k tokens</Label>
              <KeyChip testID="kc-esc" keys="esc" label="to stop" />
            </View>
            <View class="w-[420px] flex-col gap-2">
              <CheckStrip testID="checks" steps={checkSteps({ leases: "ok", gate: "ok", review: "running" })} lastRun="10:58" />
              <CheckStrip testID="checks-failed" steps={checkSteps({ leases: "ok", gate: "failed" })} />
            </View>
            <View testID="key-chips" class="flex-row items-center gap-3">
              <KeyChip testID="kc-n" keys="N" />
              <KeyChip testID="kc-split" keys={"⌘\\"} label="split" />
              <KeyChip keys="⌘⌥←→" label="move focus" />
              <KeyChip keys="/" label="filter" />
            </View>
          </Section>

          <Section title="Buttons">
            <View class="flex-row items-center gap-2">
              <ActionButton testID="btn-approve" label="Approve" kind="primary" onPress={() => act("approve")} />
              <ActionButton label="Open" kind="neutral" onPress={() => act("open")} />
              <ActionButton label="Cancel" kind="ghost" />
              <ActionButton testID="btn-yes" label="Yes" kind="attention" onPress={() => act("yes")} />
              <ActionButton testID="btn-stop" label="Stop agent" kind="danger" onPress={() => act("stop")} />
              <ActionButton testID="btn-off" label="Disabled" disabled onPress={() => act("disabled")} />
              <ActionButton label="Open pane" trailing="›" kind="ghost" size="sm" />
            </View>
          </Section>

          <Section title="Tabs">
            <View testID="tabs" class="flex-row items-center gap-1 self-start rounded-[12px] border border-hairline p-1">
              <TabChip testID="tab-worker-1" label="worker-1" harness="claude" status="working" active={tab() === "worker-1"} onPress={() => { tab.set("worker-1"); act("tab:worker-1"); }} />
              <TabChip testID="tab-lead" label="lead" harness="claude" status="idle" active={tab() === "lead"} onPress={() => { tab.set("lead"); act("tab:lead"); }} />
              <TabChip testID="tab-worker-2" label="worker-2" harness="claude" status="needs-you" active={tab() === "worker-2"} onPress={() => { tab.set("worker-2"); act("tab:worker-2"); }} />
            </View>
          </Section>

          <Section title="Sidebar">
            <View testID="kit-sidebar" class="w-72 flex-col gap-2 bg-sidebar p-2">
              <View class="flex-col gap-0.5">
                <SidebarRow testID="nav-inbox" label="Inbox" count={2} countTone="red" selected={nav() === "inbox"} onPress={() => { nav.set("inbox"); act("nav:inbox"); }} />
                <SidebarRow testID="nav-board" label="Board" selected={nav() === "board"} onPress={() => { nav.set("board"); act("nav:board"); }} />
              </View>
              <SidebarGroup testID="group-jg-uji" label="jg-uji">
                <ProjectRow testID="proj-jd" name="jonggrang-desktop" meta="main · 3" onPress={() => act("project")} />
                <AgentRow testID="row-worker-1" name="worker-1" task="pencil v3 system" harness="claude" status="working" age="4m" selected={row() === "worker-1"} onPress={() => { row.set("worker-1"); act("row:worker-1"); }} />
                <AgentRow testID="row-worker-2" name="worker-2" task="session store" harness="claude" status="needs-you" age="1m" selected={row() === "worker-2"} onPress={() => { row.set("worker-2"); act("row:worker-2"); }} />
                <AgentRow testID="row-worker-3" name="worker-3" task="shell error toast" harness="claude" status="done" age="12m" selected={row() === "worker-3"} onPress={() => { row.set("worker-3"); act("row:worker-3"); }} />
                <AgentRow testID="row-lead" name="lead" task="plan" harness="claude" status="idle" age="2h" />
                <ProjectRow name="pitaloka" meta="dev · 1" />
              </SidebarGroup>
            </View>
          </Section>

          <Section title="Mobile">
            <View class="w-[390px] flex-col gap-4 bg-background">
              <Banner
                testID="banner"
                title="worker-2 needs you"
                message="Allow edit to src/lib.rs?"
                actions={
                  <>
                    <ActionButton testID="banner-yes" label="Yes" kind="attention" size="sm" onPress={() => act("banner:yes")} />
                    <ActionButton label="No" size="sm" onPress={() => act("banner:no")} />
                  </>
                }
              />
              <Banner title="worker-4 failed" message="gate: cargo test" tone="red" />
              <GroupedList testID="glist" title="app" footer="3 agents on devbox">
                <GroupedRow testID="grow-w1" title="worker-1 · Login form" subtitle="editing Form.tsx · 4m" leading={<HarnessIcon harness="claude" size={20} />} trailing={<StatusIndicator status="working" />} chevron onPress={() => act("grow:worker-1")} />
                <GroupedRow title="worker-2 · Session store" subtitle="waiting · 1m" leading={<HarnessIcon harness="claude" size={20} />} trailing={<StatusIndicator status="needs-you" />} chevron />
                <GroupedRow title="lead" subtitle="idle · 2h" leading={<HarnessIcon harness="claude" size={20} />} dim chevron last />
              </GroupedList>
              <KeyCapsule
                testID="keys"
                active={ctrl() ? ["ctrl"] : []}
                onKey={(k) => {
                  if (k === "ctrl") ctrl.set(!ctrl());
                  act(`key:${k}`);
                }}
                trailing={
                  <RoundButton testID="keys-compose" label="Compose" onPress={() => sheet.set(true)}>
                    <Text class="font-mono text-[13px] text-foreground">Aa</Text>
                  </RoundButton>
                }
              />
            </View>
          </Section>
        </View>
      </Scroll>
      <CardSheet
        testID="kit-sheet"
        open={sheet()}
        onClose={() => sheet.set(false)}
        title="Prompt worker-1"
        footer={<ActionButton testID="kit-sheet-send" label="Send" kind="primary" onPress={() => { sheet.set(false); act("send"); }} />}
      >
        <Label testID="kit-sheet-body">Multi-line text…</Label>
      </CardSheet>
    </View>
  );
}
