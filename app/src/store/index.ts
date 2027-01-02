// The client store: what screens import from "src/store".
//
//   import { useStore } from "../store";
//   const store = useStore();          // started on first use
//   store.board()?.tasks               // signals: call to read
//   await store.reviewApprove("t1");   // actions reject with a readable error
//
// The backend is the native core, or the offline mock when `JG_MOCK=1`.
// Tests build their own: `createStore(new MockBackend(), {...})`.

import { mockRequested, nativeBackend, type Backend } from "./backend";
import { countingBackend, maybeStartDiag } from "./diag";
import { MockBackend } from "./mock";
import { createStore, type Store, type StoreOptions } from "./store";

/** Storage key of past agents' names (store.agentName), kept across launches. */
export const AGENT_NAMES_KEY = "jg.agentNames";

export * from "./types";
export type { Backend } from "./backend";
export { diffText, nativeBackend, mockRequested } from "./backend";
export { isPairCancelled } from "./promise";
export { applyDelta } from "./delta";
export * from "./drafts";
export * from "./taskSteps";
export { findProject, isProjectAmbiguous, liveAgents, paneInProject, projectOfPane, projectWorkspace, qualifyPane, type ProjectTeam } from "./scope";
export { MOCK_TOOLS, MOCK_TOOLS_050, MOCK_TOOLS_053 } from "./mock";
export { realHostBackend, REAL_PROJECTS } from "./realHost";
export { MockBackend, mockData, demoData, kindOf, v4Data, V4_AGENTS, V4_SCREENS, type MockData, type MockExtras } from "./mock";
export {
  agentStateOf,
  agentStatesOf,
  agentBusy,
  busyOf,
  TOOL_IN_FLIGHT_SECS,
  attentionCountOf,
  attentionItemsOf,
  harnessOf,
  needsInputOfHost,
  transcriptItemsOf,
  nativeParsers,
  paneInRoot,
  paneOfAgent,
  taskOfAgent,
  userLanesPending,
  activityOf,
  lastToolLine,
  pendingDep,
  toolLine,
  toolVerb,
  ACTIVITY_POLL_MS,
  ATTENTION_SECTIONS,
  QUEUE_IS_VOLATILE,
  QUEUE_RETRY_MS,
  STATE_PRIORITY,
  TranscriptCache,
  type AgentModel,
  type AgentModelOptions,
  type AgentNotice,
  type AgentState,
  type AgentStateInput,
  type AgentView,
  type AttentionItem,
  type AttentionKind,
  type AttentionSection,
  type InputOption,
  type LeaseRequest,
  type NeedsInput,
  type Parsers,
  type QueuedPrompt,
  type TranscriptItem,
} from "./agentModel";
export {
  createStore,
  countDiffFiles,
  ledgerSeconds,
  type TaskMeta,
  EVENT_KINDS,
  agentNamesIn,
  hostConfirmOf,
  isAgentId,
  isUnsupported,
  UNREAD_STATUSES,
  type StoreEventListener,
  type OnEventsOptions,
  type ReceivedBatch,
  type Store,
  type StoreOptions,
} from "./store";

let shared: Store | null = null;

/** The app's backend: the mock when `JG_MOCK=1`, else the native core. */
export function defaultBackend(): Backend {
  return mockRequested() ? MockBackend.demo() : nativeBackend();
}

/** The app-wide store, created and started on first use. */
export function useStore(): Store {
  if (!shared) {
    shared = createStore(countingBackend(defaultBackend()), { agentNamesKey: AGENT_NAMES_KEY });
    shared.start();
    maybeStartDiag(shared);
  }
  return shared;
}

/** Replaces the app-wide store (tests, or to switch backends); starts it. */
export function setStore(backend: Backend, options?: StoreOptions): Store {
  shared?.stop();
  shared = createStore(backend, options);
  shared.start();
  return shared;
}
