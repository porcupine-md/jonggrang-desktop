// The responsive navigation shell (docs/design/README.md §2-4, §6-7).
export { Shell, type ShellProps } from "./Shell";
export { createNav, type Nav, type TabState } from "./nav";
export { createMobileNav, MOBILE_TABS, type MobileNav, type MobileTab } from "./Mobile";
export { buildMenu, SHORTCUTS, shortcutLabel, type MenuCommands } from "./menu";
export { agentStatus, layoutFor, INSPECTOR_DOCK_MIN } from "./status";
