// Right-click / long-press menu for an agent, shell pane, project or machine
// (§5.8). Screens and the sidebar wrap a row in it:
//   <ItemContextMenu store={store} shell={shell} item={item}>{row}</ItemContextMenu>
// Built on base ContextMenu: `items` is the iOS/Android system menu, the drawn
// children are the menu on desktops (ui's ContextMenu passes only `items`).
// v3: radius 6 on raised, no border or shadow, Inter rows, hover surface1 (no
// blue fill), destructive in tone-red.
import { signal, Text, type JSX } from "nsh";
import { ContextMenu, MenuItem, MenuSeparator, type MenuButtonItem } from "nsh/base";
import type { Store } from "../../store";
import { ConfirmDialog, type ConfirmSpec, type MenuEntry } from "../../ui";
import { itemLabel, type NavItem, type ShellApi } from "../types";
import { menuEntries, runMenu } from "./menus";

export interface ItemContextMenuProps {
  store: Store;
  shell: ShellApi;
  item: NavItem;
  children: JSX.Element;
  testID?: string;
}

const toButtonItems = (list: MenuEntry[]): MenuButtonItem[] =>
  list.map((m) => ({ id: m.id, label: m.label, destructive: m.destructive, disabled: m.disabled }));

export function ItemContextMenu(props: ItemContextMenuProps) {
  /** Close Shell's confirm (pane_close ends the shell). */
  const dialog = signal<ConfirmSpec | null>(null);
  const ctx = { store: props.store, shell: props.shell, confirm: (spec: ConfirmSpec) => dialog.set(spec) };
  const entries = () => menuEntries(ctx, props.item);
  const choose = (id: string) => void runMenu(ctx, props.item, id);
  return (
    <>
    <ContextMenu
      testID={props.testID}
      title={itemLabel(props.item)}
      items={toButtonItems(entries())}
      onSelect={(e) => choose(e.id)}
      popupClass="min-w-48 flex-col rounded-[6px] bg-raised p-1"
      trigger={props.children}
    >
      <Each of={entries()}>
        {(m) => (
          <>
            <If when={m().separator}>
              <MenuSeparator class="mx-1 my-1 h-px bg-surface1" />
            </If>
            <MenuItem
              testID={props.testID ? `${props.testID}-${m().id}` : undefined}
              disabled={m().disabled}
              destructive={m().destructive}
              accessibilityLabel={m().label}
              onSelect={() => choose(m().id)}
              class="group h-7 flex-row items-center rounded-[4px] px-2 focus:bg-surface1 hover:bg-surface1"
            >
              <Text
                class={`font-sans text-[13px] leading-[18px] ${m().destructive ? "text-tone-red" : "text-foreground group-focus:text-strong group-hover:text-strong"} ${m().disabled ? "opacity-50" : ""}`}
              >
                {m().label}
              </Text>
            </MenuItem>
          </>
        )}
      </Each>
    </ContextMenu>
    {/* Only while open: every sidebar row has a menu, so no closed dialog per row. */}
    <If when={dialog()}>
      <ConfirmDialog testID={props.testID ? `${props.testID}-confirm` : "ctx-confirm"} spec={dialog()} onClose={() => dialog.set(null)} />
    </If>
    </>
  );
}
