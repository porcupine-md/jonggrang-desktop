// The v4 agent workspace (design/v4-SPEC.md §3.1-3.2). AgentScreen
// (screens/panes) mounts Workspace on desktop; the task drawer reuses the
// transcript components.
export { Workspace, AgentPanel, StatePill, type WorkspaceProps, type WorkspaceShell } from "./Workspace";
export { TranscriptItemView, TranscriptList, type TranscriptItemProps, type TranscriptListProps } from "./Transcript";
export { ApprovalCard, PromptBar, LeaseRequestCard, answerButtons, type AnswerButton } from "./ApprovalCard";
export { Composer, QueuedChip } from "./Composer";
export { Rail, railSteps } from "./Rail";
export * from "./model";
