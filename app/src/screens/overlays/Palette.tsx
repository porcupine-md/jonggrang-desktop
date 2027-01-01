// The v3 palette panel shared by Go to Anything and the sessions switcher
// (design/refs/ANALYSIS.md Adopt: herdr's quiet surfaces; no mockup exists).
// A 12pt rounded surface, Inter rows 28pt high, the highlighted row on raised,
// faint sentence-case section labels, shortcuts as mono keycaps, and marks drawn
// from the entry (HarnessIcon, LetterAvatar, StatusIndicator), never glyphs.
// ui's CommandPalette stays the v2 mono one for screens not yet on v3.
import { computed, Text, View, type JSX } from "nsh";
import { Command, type CommandItem, type CommandRef } from "nsh/base";
import { HarnessIcon, Icon, type IconName, Label, LetterAvatar, StatusIndicator, V3_RADIUS, type V3Tone } from "../../ui";
import type { PaletteMark, PaletteRow, PillTone } from "./entries";

/** One footer hint: a key and what it does (`↵` open). */
export interface PaletteHint {
  key: string;
  label: string;
}

export interface V3PaletteProps {
  items: PaletteRow[];
  onSelect: (id: string) => void;
  onCancel?: () => void;
  placeholder?: string;
  /** A small heading above the search field. */
  title?: string;
  hints?: PaletteHint[];
  emptyText?: string;
  query?: string;
  /** The query it opens with, the field keeping its own after that (no echo to the host per keystroke). */
  defaultQuery?: string;
  onQueryChange?: (q: string) => void;
  /** Full height (phones): the list grows instead of capping at 360pt. */
  fill?: boolean;
  /** Extra control at the right end of the footer (Open as split). */
  footerEnd?: JSX.Element;
  /** The v4 ⌘K form (§3.7): a search icon and an esc key in the field, 36pt rows, uppercase group labels. */
  v4?: boolean;
  /** Off: `items` are already filtered for `query` (the app's own matching). Default true. */
  filterable?: boolean;
  /** The highlighted row moved (⌘⏎ acts on it). */
  onHighlight?: (id: string | null) => void;
  testID?: string;
}

const PILL_CLASS: Record<PillTone, [string, string]> = {
  blue: ["bg-tone-blue/20", "text-tone-blue"],
  amber: ["bg-tone-amber-bg", "text-tone-amber"],
  red: ["bg-tone-red-bg", "text-tone-red"],
  violet: ["bg-tone-violet-bg", "text-tone-violet"],
  green: ["bg-tone-green/15", "text-tone-green"],
  neutral: ["bg-raised", "text-muted-foreground"],
};

/** A §2 status pill (Working, Review, Failed, Blocked, Done): a tinted label, never colour alone. */
export function StatusPill(props: { label: string; tone: PillTone; testID?: string }) {
  return (
    <View testID={props.testID} accessibilityLabel={props.label} class={`h-[18px] flex-row items-center px-1.5 ${V3_RADIUS.row} ${PILL_CLASS[props.tone][0]}`}>
      <Text class={`font-sans text-[11px] leading-[14px] font-medium ${PILL_CLASS[props.tone][1]}`}>{props.label}</Text>
    </View>
  );
}

/** A shortcut or key as a borderless mono keycap on raised. */
export function KeyHint(props: { label: string; testID?: string }) {
  return (
    <View testID={props.testID} class={`h-[18px] min-w-[18px] items-center justify-center bg-raised px-1 ${V3_RADIUS.sm}`}>
      <Text class="font-mono text-[11px] leading-[14px] text-muted-foreground">{props.label}</Text>
    </View>
  );
}

/** The drawn mark of a row. */
export function PaletteMarkView(props: { mark: PaletteMark }) {
  const m = () => props.mark;
  return (
    <View class="w-5 items-center justify-center">
      <If when={m().kind === "harness"}>
        <HarnessIcon harness={(m() as { harness: string }).harness} />
      </If>
      <If when={m().kind === "avatar"}>
        <LetterAvatar name={(m() as { name: string }).name} />
      </If>
      <If when={m().kind === "status"}>
        <StatusIndicator status={(m() as { status: "idle" }).status} />
      </If>
      <If when={m().kind === "icon"}>
        <Icon testID={`mark-icon-${(m() as { icon: IconName }).icon}`} name={(m() as { icon: IconName }).icon} size={16} tone={(m() as { tone?: V3Tone }).tone ?? "muted"} />
      </If>
      <If when={m().kind === "letter"}>
        <View class={`h-4 w-4 items-center justify-center bg-raised ${V3_RADIUS.sm}`}>
          <Text class={`${(m() as { mono?: boolean }).mono ? "font-mono" : "font-sans font-semibold"} text-[9px] leading-[12px] text-muted-foreground`}>
            {(m() as { letter: string }).letter}
          </Text>
        </View>
      </If>
    </View>
  );
}

export function V3Palette(props: V3PaletteProps) {
  let cmd: CommandRef | undefined;
  /** The first enabled row the list shows, for the highlight on open. */
  const firstId = () => props.items.find((i) => !i.disabled)?.id;
  // Open with the first row highlighted (the pointer resting over the panel must not pick row 2).
  queueMicrotask(() => {
    const id = firstId();
    if (cmd && id) cmd.highlight(id);
  });
  // Memoised on `props.items` (design/v6-PERF.md C1): the rows look themselves up by id
  // in one map instead of each row rebuilding it; the native list keys its rows by id.
  const byId = computed(() => new Map(props.items.map((i) => [i.id, i])));
  const items = computed((): CommandItem[] =>
    props.items.map((i) => ({ id: i.id, label: i.label, group: i.section, keywords: i.keywords, disabled: i.disabled })),
  );
  return (
    <View testID={props.testID} class={`flex-col overflow-hidden bg-surface ${V3_RADIUS.card} ${props.fill ? "flex-1" : ""}`}>
      <Command
        ref={(r) => (cmd = r)}
        class={props.fill ? "flex-1 flex-col" : "flex-col"}
        items={items()}
        query={props.query}
        defaultQuery={props.defaultQuery}
        onQueryChange={props.onQueryChange ? (e) => props.onQueryChange!(e.query) : undefined}
        placeholder={props.placeholder ?? "Search"}
        accessibilityLabel={props.title ?? "Jump to"}
        autoFocus
        separator={false}
        filterable={props.filterable ?? true}
        onSelect={(e) => props.onSelect(e.id)}
        onHighlightChange={props.onHighlight ? (e) => props.onHighlight!(e.highlighted) : undefined}
        onCancel={props.onCancel}
        searchPrefix={props.v4 ? <Icon name="search" tone="muted" /> : undefined}
        searchSuffix={props.v4 ? <KeyHint label="esc" /> : undefined}
        header={
          props.title ? (
            <View class="px-3 pt-3">
              <Label size="sm" tone="muted" medium>{props.title}</Label>
            </View>
          ) : undefined
        }
        searchBarClass={props.v4 ? "h-[52px] flex-row items-center gap-2.5 border-b border-hairline px-4" : "h-11 flex-row items-center px-3"}
        searchClass={props.v4 ? "flex-1 font-sans text-[16px] leading-[22px] text-strong" : "flex-1 font-sans text-[15px] leading-[20px] text-strong"}
        listClass={props.fill ? "flex-1 px-1.5 pb-1.5" : props.v4 ? "max-h-[420px] px-1.5 pb-1.5" : "max-h-[360px] px-1.5 pb-1.5"}
        itemClass={`group ${props.v4 ? "h-9 px-2.5" : "h-7 px-2"} flex-row items-center gap-2 ${V3_RADIUS.row} focus:bg-raised`}
        renderItem={(e) => {
          const row = () => byId().get(e.id);
          return (
            <View class={`flex-1 flex-row items-center gap-2 ${e.disabled ? "opacity-50" : ""}`}>
              <If when={row()?.mark}>
                <PaletteMarkView mark={row()!.mark!} />
              </If>
              <If when={row()?.code}>
                <Text class="font-mono text-[12px] leading-[16px] text-muted-foreground">{row()!.code!}</Text>
              </If>
              <Text
                class={`font-sans text-[13px] leading-[18px] line-clamp-1 ${row()?.destructive ? "text-tone-red" : "text-foreground group-focus:text-strong"}`}
              >
                {row()?.label ?? e.label}
              </Text>
              <If when={row()?.hint}>
                <Text class="flex-1 font-sans text-[12px] leading-[16px] text-faint line-clamp-1">{row()!.hint!}</Text>
              </If>
              <If when={!row()?.hint}>
                <View class="flex-1" />
              </If>
              <If when={row()?.pill}>
                <StatusPill label={row()!.pill!.label} tone={row()!.pill!.tone} />
              </If>
              <If when={!row()?.pill && row()?.status && row()!.status !== "idle"}>
                <StatusIndicator status={row()!.status!} showIdle={false} />
              </If>
              <If when={row()?.shortcut}>
                <KeyHint label={row()!.shortcut!} />
              </If>
            </View>
          );
        }}
        renderGroup={(g) =>
          props.v4 ? (
            <View class="h-7 justify-end px-2.5 pb-1">
              <Text class="font-sans text-[11px] leading-[14px] font-semibold text-faint">{g.heading.toUpperCase()}</Text>
            </View>
          ) : (
            <View class="h-7 justify-end px-2 pb-1">
              <Label size="xs" tone="faint" medium>{g.heading}</Label>
            </View>
          )
        }
        empty={
          <View class="px-3 py-4">
            <Label tone="muted">{props.emptyText ?? "No matches"}</Label>
          </View>
        }
        footer={
          (props.hints && props.hints.length > 0) || props.footerEnd ? (
            <View
              testID={props.testID ? `${props.testID}-footer` : undefined}
              class={`${props.v4 ? "h-9 gap-1.5 border-t border-hairline px-3" : "h-8 gap-3 bg-raised/40 px-3"} flex-row items-center`}
            >
              <Each of={props.hints ?? []}>
                {(h) => (
                  <View class={`shrink-0 flex-row items-center ${props.v4 ? "gap-0.5" : "gap-1"}`}>
                    <KeyHint label={h().key} />
                    <Label size="sm" tone="faint">{h().label}</Label>
                  </View>
                )}
              </Each>
              <If when={props.footerEnd}>
                <View class="flex-1" />
                {props.footerEnd}
              </If>
            </View>
          ) : undefined
        }
      />
    </View>
  );
}
