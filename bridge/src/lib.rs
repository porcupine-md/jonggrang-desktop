//! # jg-bridge
//!
//! A UI-friendly async layer over [`jonggrang_sdk`] for the native jonggrang
//! desktop app. No UI code: the app calls these from its own runtime
//! (tokio) and renders what they return.
//!
//! - [`Bridge`]: the device key and paired machines (jonggrang's tunnel dir
//!   by default), pairing by ticket + code, by `jonggrang://pair` URI, or by
//!   lite address, and connecting.
//! - [`Connection`]: a reconnecting connection, publishing [`ConnState`]
//!   (connecting / online / offline / revoked / not paired / mode too low)
//!   and the current [`Remote`] on watch channels. Its logic is the pure
//!   state machine [`Fsm`].
//! - [`Remote`]: typed snapshot calls (board, tasks, agents, reviews, candi
//!   workspaces/tabs/panes, pane text, diffs, files, memory) and actions
//!   (tasks, agents, reviews, pane input), plus [`Remote::subscribe`] for
//!   events as typed [`Event`]s with cursor and reset handling.
//! - 0.48 tools ([`Remote::pane_stream`], [`Remote::layout_get`],
//!   files/git, [`Remote::host_info`] …): hosts before 0.48 refuse them
//!   ([`is_unsupported`]); hide the feature then.
//! - 0.50 agent tools ([`Remote::agent_transcript`], the prompt queue
//!   [`Remote::agent_prompt_with`] / [`Remote::agent_prompt_list`],
//!   [`Remote::agent_interrupt`], [`Remote::harness_status`]) and the
//!   `agent.state` / `agent.prompt` / `agent.transcript` events: check
//!   [`Remote::features`]; a 0.49 host has none of them.
//! - 0.53 ([`Features::shell`], [`Features::ping`]): the interactive
//!   terminal ([`Remote::pane_open_shell`], [`Remote::pane_write`],
//!   [`Remote::pane_resize`], [`Remote::pane_close`]), [`Remote::host_ping`]
//!   for latency, typed files/git/host/session results (the SDK's structs,
//!   re-exported), structured error codes (`Error::code()` stable,
//!   `detail` finer) and `project.opened` / `project.closed`
//!   ([`Event::Project`]).
//! - [`detect_needs_input`] / [`parse_transcript`]: pure parsers over a
//!   pane's text for the needs-input state and the Conversation view: the
//!   fallback for 0.49 hosts and harnesses without a transcript log.
//! - [`Remote::pending_confirms`]: host confirms already waiting when the
//!   client connects (from `events_history`), to seed the live
//!   `host.confirm_*` events.
//! - [`StdioTransport`]: `jonggrang mcp --operator` over SSH or on this
//!   computer (desktop only), saved with [`Bridge::add_ssh_machine`] /
//!   [`Bridge::add_local_machine`] next to the paired machines.
//! - [`Transport`]: the seam to the wire; [`MockTransport`] answers from
//!   canned replies for tests.
//!
//! ```no_run
//! # async fn demo() -> jg_bridge::Result<()> {
//! use jg_bridge::{Bridge, ConnectOptions, EventFilter};
//!
//! let bridge = Bridge::open_default("jonggrang-desktop")?;
//! let conn = bridge.connection("work", ConnectOptions::default())?;
//! let remote = conn.wait_online().await?.with_project("my-app");
//! let mut events = remote.subscribe(EventFilter::default(), None);
//! let board = remote.team_status().await?;
//! println!("{} tasks", board.tasks.len());
//! while let Some(batch) = events.next().await {
//!     let batch = batch?;
//!     if batch.reset { /* re-fetch the snapshot */ }
//!     for e in batch.events { println!("{e:?}"); }
//! }
//! # Ok(()) }
//! ```

mod agents;
mod bridge;
mod confirms;
mod conn;
mod events;
mod remote;
mod screen;
mod stdio;
mod terminal;
mod tools;
mod transport;

pub use agents::{Features, PromptOptions};
pub use bridge::{Bridge, MachineEntry, PairOffer, PairStep, LOCAL_MACHINE_ID, LOCAL_MACHINE_NAME};
pub use conn::{
    effective_mode, is_connection_error, Backoff, ConnState, ConnectOptions, Connected,
    Connection, Connector, Effect, Fsm, Input, SdkConnector,
};
pub use events::{
    apply_agent_state, apply_delta, CandiAction, DeltaAgent, DeltaLease, DeltaTask, Event, EventBatch, EventFilter,
    LedgerDelta, LedgerEvent, LedgerFamily, Subscription,
};
pub use tools::{
    is_unsupported, is_valid_key, program_status, FileEntry, FileList, GitBranch, GitBranches,
    GitChange, GitCommit, GitDiff, GitDiffFile, GitHunk, GitLog, GitStatus, GrepMatch, GrepResult,
    GateLog, HostInfo, PaneRead, SessionCreated, SessionKilled, SessionRenamed, KEY_ALIASES, KEY_MODIFIERS, KEY_MODIFIER_ALIASES, KEY_NAMES,
};
pub use confirms::{pending_confirms, PendingConfirm, CONFIRM_HISTORY, CONFIRM_KINDS};
pub use remote::{pane_sessions_in, takes_project, Remote, Snapshot, PROJECT_TOOLS};
pub use screen::{
    detect_needs_input, parse_transcript, Harness, InputOption, Item, NeedsInput, NeedsInputKind,
};
pub use stdio::{
    check_session, classify_exit, startup_reason, find_jonggrang, parse_saved_ssh, saved_ssh_machines, shell_quote,
    decode_pane_output, parse_machine_install, ssh_remote_command, MachineInstall, stdio_code, PushItem, SavedSshMachine, SshTarget, StdioCommand, StdioConnector, StdioTransport, SSH_REMOTE_COMMAND, STDIO_CODES,
    STDIO_INIT_TIMEOUT,
};
pub use terminal::{base64, names_panes, version_at_least, writes_utf8_exact, HostPing, ShellPane, PANE_WRITE_MAX};
pub use transport::{
    is_long_poll, BoxFut, EventFeed, FeedGuard, MockReply, MockTransport, PaneWatch, SdkTransport, Transport,
    TransportKind, LONG_POLL_TOOLS,
};

/// The SDK, for its argument structs (`api::TaskAddArgs`, ...) and types.
pub use jonggrang_sdk;
pub use jonggrang_sdk::api;
pub use jonggrang_sdk::{
    Error, Grant, Machine, Mode, PairCancel, PaneEvent, PaneSnapshot, Result, Value,
};
