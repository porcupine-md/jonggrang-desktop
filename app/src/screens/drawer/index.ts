// The v4 task drawer (design/v4-SPEC.md §3.4). Screens open it with
// openTaskDrawer(id, { tab?, file? }); the shell mounts <TaskDrawerHost> once.
export { TaskDrawer, TaskDrawerHost, type TaskDrawerProps, type TaskDrawerHostProps } from "./TaskDrawer";
export {
  openTaskDrawer,
  closeTaskDrawer,
  setDrawerTab,
  taskDrawerState,
  pendingComments,
  type OpenTaskDrawerOptions,
  type TaskDrawerState,
} from "./controller";
export { DRAWER_TABS, type DrawerTab, type PendingComment } from "./model";
