// v3 building blocks of the Files screen (design/previews/v3/desktop-files.png,
// mobile-04-files-changes.png): the segmented control, the file status badge,
// +/- counts, a muted-dir path, and the unified / split diff renderer.
import { Text, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { Label } from "../../ui";
import { FILE_STATUS, hunkRows, splitPath, splitRows, type ChangeFile, type DiffRow, type FileStatus, type GitHunk } from "./model";
import { testKey } from "./GitViews";

export type DiffLayout = "unified" | "split";

// ---------------------------------------------------------------- Segmented

export interface SegItem {
  id: string;
  label: string;
}

/** The v3 segmented control: surface track, raised selected segment, Inter labels. */
export function Segmented(props: {
  items: SegItem[];
  value: string;
  onChange: (id: string) => void;
  /** Segments share the width (default true). */
  fill?: boolean;
  /** 32pt touch height (mobile). */
  large?: boolean;
  label: string;
  testID: string;
}) {
  return (
    <Tabs testID={props.testID} accessibilityLabel={props.label} orientation="horizontal" class="flex-row rounded-[6px] bg-surface p-0.5">
      <Each of={props.items}>
        {(it) => (
          <Tab
            testID={`${props.testID}-${it().id}`}
            selected={props.value === it().id}
            onPress={() => props.onChange(it().id)}
            class={`group flex-row items-center justify-center rounded-[4px] px-3 selected:bg-raised ${props.fill === false ? "" : "flex-1"} ${props.large ? "h-8" : "h-6"}`}
          >
            <Text class={`font-sans ${props.large ? "text-[13px] leading-[18px]" : "text-[12px] leading-[16px]"} font-medium text-muted-foreground group-selected:text-strong`}>
              {it().label}
            </Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

// ---------------------------------------------------------------- file badge, counts, path

const BADGE_BG: Record<FileStatus, string> = {
  added: "bg-tone-green/20",
  modified: "bg-tone-amber-bg",
  deleted: "bg-tone-red-bg",
  renamed: "bg-primary/20",
  untracked: "bg-raised",
  conflict: "bg-tone-red-bg",
};
const BADGE_TEXT: Record<FileStatus, string> = {
  added: "text-tone-green",
  modified: "text-tone-amber",
  deleted: "text-tone-red",
  renamed: "text-tone-blue",
  untracked: "text-muted-foreground",
  conflict: "text-tone-red",
};

/** The square M / A / D / R / ? / U badge (letter + colour, never colour alone). */
export function FileBadge(props: { status: FileStatus; large?: boolean; testID?: string }) {
  return (
    <View
      testID={props.testID}
      accessibilityLabel={FILE_STATUS[props.status].label}
      class={`items-center justify-center rounded-[4px] ${props.large ? "h-6 w-6" : "h-4 w-4"} ${BADGE_BG[props.status]}`}
    >
      <Text class={`font-mono font-bold ${props.large ? "text-[12px]" : "text-[10px]"} leading-[14px] ${BADGE_TEXT[props.status]}`}>{FILE_STATUS[props.status].letter}</Text>
    </View>
  );
}

/** `+10 −1` in green / red mono; unknown counts draw nothing. */
export function Counts(props: { added: number | null; removed: number | null; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-1.5">
      <If when={props.added !== null && props.added > 0}>
        <Text class="font-mono text-[12px] leading-[16px] text-tone-green">{`+${props.added ?? 0}`}</Text>
      </If>
      <If when={props.removed !== null && props.removed > 0}>
        <Text class="font-mono text-[12px] leading-[16px] text-tone-red">{`−${props.removed ?? 0}`}</Text>
      </If>
    </View>
  );
}

/** A path with its folder muted and the file name strong (mono). */
export function PathText(props: { path: string; bold?: boolean; testID?: string }) {
  const p = () => splitPath(props.path);
  return (
    <View testID={props.testID} accessibilityLabel={props.path} class="flex-1 flex-row items-center overflow-hidden">
      <If when={p().dir}>
        <Text class="shrink font-mono text-[13px] leading-[18px] line-clamp-1 text-muted-foreground">{`${p().dir}/`}</Text>
      </If>
      <Text class={`font-mono text-[13px] leading-[18px] line-clamp-1 text-strong ${props.bold ? "font-semibold" : ""}`}>{p().name}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- diff renderer

const CODE = "font-mono text-[12px] leading-[20px]";
const rowBg = (r: DiffRow | null) => (r === null ? "bg-surface" : r.kind === "add" ? "bg-tone-green/15" : r.kind === "remove" ? "bg-tone-red/15" : "");
const sign = (r: DiffRow) => (r.kind === "add" ? "+" : r.kind === "remove" ? "-" : " ");
const signTone = (r: DiffRow) => (r.kind === "add" ? "text-tone-green" : r.kind === "remove" ? "text-tone-red" : "text-faint");
const num = (n: number | null) => (n === null ? "" : String(n));

/** The hunk header wraps rather than losing its end (`@@ … @@ export function LoginForm() {`). */
function HunkHeader(props: { header: string; testID: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center px-3 min-h-6 bg-surface border-y border-hairline">
      <Text testID={`${props.testID}-text`} class={`flex-1 ${CODE} text-tone-blue`}>{props.header}</Text>
    </View>
  );
}

/** A cell of the 12 pt mono code font (JetBrains Mono: 0.6 em). */
const CODE_CELL = 12 * 0.6;
/** Columns a tab takes in the diff. */
const TAB_COLS = 4;

/** A code line's leading whitespace in columns, and the rest (a wrapped line hangs under the rest). */
export function codeIndent(text: string): { cols: number; rest: string } {
  const lead = /^[ \t]*/.exec(text)![0];
  if (lead.length === text.length) return { cols: 0, rest: text };
  let cols = 0;
  for (const ch of lead) cols += ch === "\t" ? TAB_COLS - (cols % TAB_COLS) : 1;
  return { cols, rest: text.slice(lead.length) };
}

/** A diff row's code: its indent as a fixed gap, so wrapped rows continue under the code, not the gutter. */
function CodeText(props: { text: string; tone: string }) {
  const ind = () => codeIndent(props.text);
  return (
    <View class="flex-1 flex-row">
      <If when={ind().cols > 0}>
        <View style={{ width: ind().cols * CODE_CELL }} />
      </If>
      <Text class={`flex-1 ${CODE} ${props.tone}`}>{ind().rest}</Text>
    </View>
  );
}

function UnifiedRow(props: { row: DiffRow; compact?: boolean }) {
  return (
    <View class={`flex-row ${props.compact ? "pr-3" : "pr-6"} ${rowBg(props.row)}`}>
      <Text class={`${props.compact ? "w-7" : "w-12"} text-right pr-2 ${CODE} text-faint`}>{num(props.row.oldNo)}</Text>
      <Text class={`${props.compact ? "w-7" : "w-12"} text-right pr-2 ${CODE} text-faint`}>{num(props.row.newNo)}</Text>
      <Text class={`w-4 ${CODE} ${signTone(props.row)}`}>{sign(props.row)}</Text>
      <CodeText text={props.row.text} tone={props.row.kind === "meta" ? "text-muted-foreground" : "text-foreground"} />
    </View>
  );
}

function SplitSide(props: { row: DiffRow | null; side: "left" | "right" }) {
  const no = () => (props.row ? (props.side === "left" ? props.row.oldNo : props.row.newNo) : null);
  return (
    <View class={`flex-1 flex-row pr-4 ${rowBg(props.row)} ${props.side === "left" ? "border-r border-hairline" : ""}`}>
      <Text class={`w-12 text-right pr-2 ${CODE} text-faint`}>{num(no())}</Text>
      <Text class={`w-4 ${CODE} ${props.row ? signTone(props.row) : "text-faint"}`}>{props.row ? sign(props.row) : " "}</Text>
      <CodeText text={props.row?.text ?? ""} tone="text-foreground" />
    </View>
  );
}

/** A file's hunks as unified rows (two line-number columns) or side by side. */
export function DiffLines(props: { hunks: GitHunk[]; layout: DiffLayout; compact?: boolean; testID: string }) {
  return (
    <View testID={props.testID} class="flex-col">
      <Each of={props.hunks}>
        {(h, i) => (
          <View class="flex-col">
            <HunkHeader testID={`${props.testID}-hunk-${i()}`} header={h().header} />
            <If when={props.layout === "split"}>
              <Each of={splitRows(hunkRows(h()))}>
                {(r) => (
                  <View class="flex-row">
                    <SplitSide row={r().left} side="left" />
                    <SplitSide row={r().right} side="right" />
                  </View>
                )}
              </Each>
            </If>
            <If when={props.layout !== "split"}>
              <Each of={hunkRows(h())}>{(r) => <UnifiedRow row={r()} compact={props.compact} />}</Each>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

/** One file's diff body, or why there is none (binary, untracked, not loaded). */
export function FileDiff(props: { file: ChangeFile; layout: DiffLayout; compact?: boolean; testID?: string }) {
  const id = () => props.testID ?? `diff-file-${testKey(props.file.path)}`;
  return (
    <View testID={id()} class="flex-col">
      <If when={props.file.binary}>
        <Label class="px-3 py-2" size="sm" tone="muted">Binary file</Label>
      </If>
      <If when={!props.file.binary && props.file.status === "untracked"}>
        <Label testID={`${id()}-untracked`} class="px-3 py-2" size="sm" tone="muted">Untracked: not in git yet. Stage it to include it, or open the file.</Label>
      </If>
      <If when={!props.file.binary && props.file.status === "conflict"}>
        <Label class="px-3 py-2" size="sm" tone="red">Merge conflict: resolve it on the host, then stage the file.</Label>
      </If>
      <If when={!props.file.binary && props.file.status !== "untracked" && props.file.hunks === null}>
        <Label class="px-3 py-2" size="sm" tone="muted">Loading the diff…</Label>
      </If>
      <If when={props.file.hunks !== null && props.file.hunks.length > 0}>
        <DiffLines testID={`${id()}-lines`} hunks={props.file.hunks ?? []} layout={props.layout} compact={props.compact} />
      </If>
    </View>
  );
}
