// Inbox (v4 §3.5): the attention inbox over the store's attention items.
// model.ts keeps the v3 row helpers the shell's toasts and the machines rows read.
export * from "./model";
export * from "./attention";
export * from "./autoAllow";
export { InboxScreen, itemTestId, setInboxTaskOpener, type TaskTab } from "./Inbox";
