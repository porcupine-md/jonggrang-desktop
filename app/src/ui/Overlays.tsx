// Popups and sheets (README §5.6): mantle surface, 1pt ring border, --radius.
import { Text, View } from "nsh";
import {
  Command,
  ContextMenu as BaseContextMenu,
  Menu as BaseMenu,
  MenuItem,
  MenuSeparator,
  Sheet as BaseSheet,
  Toast as BaseToast,
  ToastStack,
  type CommandItem,
  type MenuButtonItem,
} from "nsh/base";
import type { JSX } from "nsh";
import { Mono } from "./Mono";
import { type Tone, TEXT_SIZE, TONE_BORDER, TONE_TEXT } from "./tokens";

const POPUP = "rounded-(--radius) border border-ring bg-popover shadow-md";

// ---------------------------------------------------------------- Sheet

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  side?: "bottom" | "right" | "left" | "top";
  /** Bottom sheet detents (fractions of the screen), e.g. [0.5, 1]. */
  detents?: number[];
  footer?: JSX.Element;
  children?: JSX.Element;
  testID?: string;
}

/** A side or bottom sheet over a `crust` 60% backdrop. */
export function Sheet(props: SheetProps) {
  const side = () => props.side ?? "right";
  const shape = () =>
    side() === "bottom" ? "rounded-t-xl" : side() === "top" ? "rounded-b-xl" : side() === "right" ? "w-96" : "w-80";
  return (
    <BaseSheet
      testID={props.testID}
      open={props.open}
      side={side()}
      detents={props.detents as any}
      grabber={side() === "bottom"}
      grabberClass="h-1 w-9 rounded-full bg-surface1"
      accessibilityLabel={props.title}
      onOpenChange={(e) => {
        if (!e.open) props.onClose();
      }}
      backdropClass="bg-crust/60"
      popupClass={`flex-col bg-popover ${shape()}`}
      footer={props.footer}
      footerClass="flex-row justify-end gap-2 border-t border-border p-3"
    >
      <If when={props.title}>
        <View class="flex-row items-center border-b border-border px-4 py-3">
          <Text class={`${TEXT_SIZE.lg} font-semibold text-foreground`}>{props.title!}</Text>
        </View>
      </If>
      <View class="flex-1 p-4">{props.children}</View>
    </BaseSheet>
  );
}

/** A bottom sheet (mobile compose, task detail). */
export function BottomSheet(props: Omit<SheetProps, "side">) {
  return <Sheet {...props} side="bottom" />;
}

// ---------------------------------------------------------------- Toast

export interface ToastProps {
  title: string;
  message?: string;
  tone?: Tone;
  glyph?: string;
  onPress?: () => void;
  onDismiss?: () => void;
  testID?: string;
}

/** A toast card; place several in a `ToastHost`. */
export function Toast(props: ToastProps) {
  const tone = () => props.tone ?? "info";
  return (
    <BaseToast
      testID={props.testID}
      accessibilityLabel={props.message ? `${props.title}: ${props.message}` : props.title}
      swipeDirection="right"
      onDismissRequest={props.onDismiss}
      class={`flex-row items-start gap-2 rounded-(--radius) border bg-popover p-3 shadow-md ${TONE_BORDER[tone()]}`}
    >
      <If when={props.glyph}>
        <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[tone()]}`}>{props.glyph!}</Text>
      </If>
      <View class="flex-1 flex-col">
        <Text class={`font-mono ${TEXT_SIZE.sm} font-semibold text-popover-foreground`}>{props.title}</Text>
        <If when={props.message}>
          <Text class={`font-mono ${TEXT_SIZE.xs} text-muted-foreground`}>{props.message!}</Text>
        </If>
      </View>
    </BaseToast>
  );
}

/** Stacks toasts at a corner (default bottom-right on desktop). */
export function ToastHost(props: { children?: JSX.Element; placement?: "topCenter" | "bottomCenter" | "bottomRight" | "topRight"; testID?: string }) {
  const p = () => props.placement ?? "bottomRight";
  return (
    <ToastStack
      testID={props.testID}
      placement={p()}
      class={`absolute w-80 ${p().startsWith("top") ? "top-3" : "bottom-8"} ${p().endsWith("Right") ? "right-3" : "left-3 right-3 w-auto"}`}
    >
      {props.children}
    </ToastStack>
  );
}

// ---------------------------------------------------------------- CommandPalette

export interface PaletteItem {
  id: string;
  label: string;
  /** Section heading. */
  section?: string;
  keywords?: string[];
  /** Shortcut hint shown right (`ctrl+b g`); display only, not bound. */
  hint?: string;
  /** Leading glyph (status, kind). */
  glyph?: string;
  glyphTone?: Tone;
  disabled?: boolean;
}

export interface CommandPaletteProps {
  items: PaletteItem[];
  onSelect: (id: string) => void;
  onCancel?: () => void;
  placeholder?: string;
  title?: string;
  /** Footer hint line (`↑↓ move  ↵ open  esc cancel`). */
  footer?: string;
  emptyText?: string;
  query?: string;
  onQueryChange?: (q: string) => void;
  testID?: string;
}

/** Filterable list with sections, on base `Command`. */
export function CommandPalette(props: CommandPaletteProps) {
  const byId = () => new Map(props.items.map((i) => [i.id, i]));
  const items = (): CommandItem[] =>
    props.items.map((i) => ({ id: i.id, label: i.label, group: i.section, keywords: i.keywords, disabled: i.disabled }));
  return (
    <View testID={props.testID} class={`flex-col overflow-hidden ${POPUP}`}>
      <Command
        items={items()}
        query={props.query}
        onQueryChange={props.onQueryChange ? (e) => props.onQueryChange!(e.query) : undefined}
        placeholder={props.placeholder ?? "/ search"}
        onSelect={(e) => props.onSelect(e.id)}
        onCancel={props.onCancel}
        header={
          props.title ? (
            <View class="px-3 pt-2">
              <Mono bold tone="accent">{props.title}</Mono>
            </View>
          ) : undefined
        }
        searchBarClass="flex-row items-center border-b border-border px-3 h-9"
        searchClass={`flex-1 font-mono ${TEXT_SIZE.sm} text-foreground`}
        listClass="max-h-80"
        itemClass="group h-6 flex-row items-center gap-2 px-3 focus:bg-primary"
        renderItem={(e) => (
          <View class="flex-1 flex-row items-center gap-2">
            <If when={byId().get(e.id)?.glyph}>
              <Text class={`font-mono ${TEXT_SIZE.sm} ${TONE_TEXT[byId().get(e.id)?.glyphTone ?? "muted"]} group-focus:text-primary-foreground`}>
                {byId().get(e.id)!.glyph!}
              </Text>
            </If>
            <Text class={`flex-1 font-mono ${TEXT_SIZE.sm} text-popover-foreground group-focus:text-primary-foreground group-focus:font-bold ${e.disabled ? "opacity-50" : ""}`}>
              {e.label}
            </Text>
            <If when={byId().get(e.id)?.hint}>
              <Text class={`font-mono ${TEXT_SIZE.xs} text-muted-foreground group-focus:text-primary-foreground`}>{byId().get(e.id)!.hint!}</Text>
            </If>
          </View>
        )}
        renderGroup={(g) => (
          <View class="h-6 justify-center px-3">
            <Text class={`font-mono ${TEXT_SIZE.xs} font-semibold text-muted-foreground`}>{g.heading.toUpperCase()}</Text>
          </View>
        )}
        empty={
          <View class="p-3">
            <Mono tone="muted">{props.emptyText ?? "no matches"}</Mono>
          </View>
        }
        footer={
          props.footer ? (
            <View class="border-t border-border px-3 py-1">
              <Mono size="xs" tone="muted">{props.footer}</Mono>
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

// ---------------------------------------------------------------- Menu / ContextMenu

export interface MenuEntry {
  id: string;
  label: string;
  destructive?: boolean;
  disabled?: boolean;
  checked?: boolean;
  /** A separator before this entry. */
  separator?: boolean;
  /** Submenu entries (`Move to tab ▸`). */
  items?: MenuEntry[];
}

const toButtonItems = (list: MenuEntry[]): MenuButtonItem[] =>
  list.map((m) => ({
    id: m.id,
    label: m.label,
    destructive: m.destructive,
    disabled: m.disabled,
    checked: m.checked,
    items: m.items ? toButtonItems(m.items) : undefined,
  }));

export interface MenuProps {
  /** What opens it when pressed. */
  trigger: JSX.Element;
  items: MenuEntry[];
  onSelect: (id: string) => void;
  placement?: "top" | "bottom" | "left" | "right";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
}

/** A dropdown menu (global menu, new tab chooser). */
export function Menu(props: MenuProps) {
  return (
    <BaseMenu
      testID={props.testID}
      trigger={props.trigger}
      placement={props.placement ?? "bottom"}
      open={props.open}
      onOpenChange={props.onOpenChange ? (e) => props.onOpenChange!(e.open) : undefined}
      popupClass={`min-w-44 flex-col py-1 ${POPUP}`}
      backdropClass="bg-crust/40"
    >
      <Each of={props.items}>
        {(m) => (
          <>
            <If when={m().separator}>
              <MenuSeparator class="my-1 h-px bg-border" />
            </If>
            <MenuItem
              testID={props.testID ? `${props.testID}-${m().id}` : undefined}
              disabled={m().disabled}
              destructive={m().destructive}
              checked={m().checked}
              accessibilityLabel={m().label}
              onSelect={() => props.onSelect(m().id)}
              class="group h-6 flex-row items-center px-3 focus:bg-primary hover:bg-primary"
            >
              <Text
                class={`font-mono ${TEXT_SIZE.sm} ${m().destructive ? "text-destructive" : "text-popover-foreground"} group-focus:text-primary-foreground group-hover:text-primary-foreground ${m().disabled ? "opacity-50" : ""}`}
              >
                {m().checked ? `✓ ${m().label}` : m().label}
              </Text>
            </MenuItem>
          </>
        )}
      </Each>
    </BaseMenu>
  );
}

export interface ContextMenuProps {
  items: MenuEntry[];
  onSelect: (id: string) => void;
  title?: string;
  disabled?: boolean;
  /** The view a right click / long press opens it on. */
  children: JSX.Element;
  testID?: string;
}

/** A right-click / long-press menu (pane, tab, space, inbox row). `items` is the
 * iOS/Android system menu; the MenuItem children are the drawn menu on desktops
 * (base ContextMenu ignores `items` there). */
export function ContextMenu(props: ContextMenuProps) {
  return (
    <BaseContextMenu
      testID={props.testID}
      items={toButtonItems(props.items)}
      title={props.title}
      disabled={props.disabled}
      onSelect={(e) => props.onSelect(e.id)}
      popupClass={`min-w-44 flex-col py-1 ${POPUP}`}
      trigger={props.children}
    >
      <Each of={props.items}>
        {(m) => (
          <>
            <If when={m().separator}>
              <MenuSeparator class="my-1 h-px bg-border" />
            </If>
            <MenuItem
              testID={props.testID ? `${props.testID}-${m().id}` : undefined}
              disabled={m().disabled}
              destructive={m().destructive}
              checked={m().checked}
              accessibilityLabel={m().label}
              onSelect={() => props.onSelect(m().id)}
              class="group h-6 flex-row items-center px-3 focus:bg-primary hover:bg-primary"
            >
              <Text
                class={`font-mono ${TEXT_SIZE.sm} ${m().destructive ? "text-destructive" : "text-popover-foreground"} group-focus:text-primary-foreground group-hover:text-primary-foreground ${m().disabled ? "opacity-50" : ""}`}
              >
                {m().checked ? `✓ ${m().label}` : m().label}
              </Text>
            </MenuItem>
          </>
        )}
      </Each>
    </BaseContextMenu>
  );
}
