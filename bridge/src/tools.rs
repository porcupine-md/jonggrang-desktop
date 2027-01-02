//! The 0.48 operator tools: pane stream, paged/ANSI `pane_read`, layout,
//! seen state, files and git, reviews, host info and candi sessions.
//!
//! Hosts before 0.48 answer these with `unknown tool: …` ([`is_unsupported`]):
//! the UI hides the feature then. Check [`Remote::supports`] up front, or
//! handle the error per call.

use jonggrang_sdk::api::{
    DiffAgainst, FilesListArgs, GateLogArgs, GitBranchSwitchArgs, GitBranchesArgs, GitCommitArgs, GitDiffArgs,
    GitLogArgs, GitStageArgs, GitStatusArgs, GitUnstageArgs, GrepArgs, HostInfoArgs, LayoutGetArgs,
    LayoutInfo, MarkSeenArgs, PaneInfo, PaneReadArgs, ReviewListArgs, ReviewQueue,
    SessionCreateArgs, SessionKillArgs, SessionRenameArgs, SplitResizeArgs, TabMoveArgs,
    TabRenameArgs, Tool,
};
use jonggrang_sdk::{Error, PaneOptions, Result, Value};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::remote::Remote;
use crate::transport::PaneWatch;

/// True when `e` says the host does not have this tool or stream (a host
/// before 0.48): hide the feature instead of showing an error.
pub fn is_unsupported(e: &Error) -> bool {
    match e {
        Error::VersionMismatch(_) => true,
        // `unknown_tool` is the finer code (0.53 `detail`; older hosts sent it
        // as the code); 0.53 `unsupported` is a candi too old for the tool.
        Error::Tool { message, code, detail, .. } => {
            matches!(code.as_deref(), Some("unknown_tool" | "unsupported"))
                || detail.as_deref() == Some("unknown_tool")
                || message.starts_with("unknown tool")
        }
        Error::Rpc { code, host_code, .. } => {
            *code == -32601 || host_code.as_deref() == Some("unsupported")
        }
        _ => false,
    }
}

/// The named keys `pane_keys` accepts (0.48 spec `key_names`), besides any
/// single character and `f1`..`f12`.
pub const KEY_NAMES: &[&str] = &[
    "enter", "esc", "tab", "backspace", "space", "up", "down", "left", "right", "menu", "plus",
    "minus", "comma", "period", "slash", "backslash", "quote", "double_quote", "semicolon",
    "colon", "percent", "ampersand", "backtick",
];

/// Aliases of [`KEY_NAMES`] the host also takes (`key_names` aliases):
/// `Escape` is `esc`, `return` is `enter` ...
pub const KEY_ALIASES: &[(&str, &str)] = &[
    ("return", "enter"),
    ("escape", "esc"),
    ("bs", "backspace"),
    ("double-quote", "double_quote"),
];

/// The modifiers of a `pane_keys` key, joined with `+` before it (`ctrl+c`).
pub const KEY_MODIFIERS: &[&str] = &["ctrl", "shift", "alt", "cmd", "hyper"];

/// Aliases of [`KEY_MODIFIERS`] (`control+c` is `ctrl+c`).
pub const KEY_MODIFIER_ALIASES: &[(&str, &str)] = &[
    ("control", "ctrl"),
    ("option", "alt"),
    ("meta", "alt"),
    ("command", "cmd"),
    ("super", "cmd"),
];

/// Whether `key` is a key name `pane_keys` accepts: modifiers, then a named
/// key, a function key or one character. Names and aliases are
/// case-insensitive (`Escape`, `Ctrl+C`), as on the host; `C-c` is `ctrl+c`.
pub fn is_valid_key(key: &str) -> bool {
    // One character is always a key (`A` is shift+a, `+` is plus).
    if key.chars().count() == 1 {
        return true;
    }
    let low = key.to_ascii_lowercase();
    if let Some(c) = low.strip_prefix("c-") {
        return c.chars().count() == 1;
    }
    let mut parts: Vec<&str> = low.split('+').collect();
    // `ctrl++` would be ambiguous: `plus` names it.
    let Some(base) = parts.pop().filter(|b| !b.is_empty()) else {
        return false;
    };
    let modifier = |m: &&str| KEY_MODIFIERS.contains(m) || KEY_MODIFIER_ALIASES.iter().any(|(a, _)| a == m);
    if !parts.iter().all(modifier) {
        return false;
    }
    let fkey = base
        .strip_prefix('f')
        .and_then(|n| n.parse::<u8>().ok())
        .is_some_and(|n| (1..=12).contains(&n));
    KEY_NAMES.contains(&base)
        || KEY_ALIASES.iter().any(|(a, _)| *a == base)
        || fkey
        || key.rsplit('+').next().is_some_and(|b| b.chars().count() == 1)
}

/// `gate_log`: the end of a task's newest gate log (0.49). A task whose
/// gate never ran answers `no gate log for task …` as an error. 0.53 hosts
/// fall back to the gate output the ledger keeps (the last 64 KiB of the
/// task's last gate run) when the log file is gone, e.g. for a gate run in
/// another checkout: `source` is `ledger`, `path` is null, and `passed`,
/// `run`, `exit` and `at` describe that run (API_GAPS 36).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GateLog {
    #[serde(default)]
    pub task: String,
    /// `log` (the log file) or `ledger` (0.53); absent before 0.53.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// The log file on the host; null for `source: ledger`.
    #[serde(default)]
    pub path: Option<String>,
    /// The log's full size.
    #[serde(default)]
    pub bytes: u64,
    /// Only the end is in `text` (cut at a line start).
    #[serde(default)]
    pub truncated: bool,
    /// The log text, secrets redacted.
    #[serde(default)]
    pub text: String,
    /// `source: ledger` only: whether that gate run passed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub passed: Option<bool>,
    /// `source: ledger` only: where the gate ran (e.g. `isolated`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run: Option<String>,
    /// `source: ledger` only: how it ended (e.g. `exit code 101`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit: Option<String>,
    /// `source: ledger` only: when it ran (Unix seconds).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<i64>,
}

impl GateLog {
    /// Whether the text comes from the ledger's copy, not a log file (0.53).
    pub fn from_ledger(&self) -> bool {
        self.source.as_deref() == Some("ledger")
    }
}

// 0.53: files_list, grep, git_status/log/branches/diff, host_info and the
// session_* tools are typed in the SDK (generated from the spec's output
// schemas). The bridge re-exports them under its old names; hosts 0.48-0.52
// send the same JSON, so they decode the same way.
pub use jonggrang_sdk::api::{
    FileEntry, FilesList as FileList, GitBranch, GitBranches, GitCommit, GitDiff, GitDiffFile,
    GitDiffHunk as GitHunk, GitFileChange as GitChange, GitLog, GitStatus, GrepMatch, GrepResult,
    HostInfo, SessionCreated, SessionKilled, SessionRenamed,
};

/// How `pane_read` reads ([`Remote::pane_read_with`]).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PaneRead {
    /// Lines from the end (or before `offset`).
    pub lines: Option<u64>,
    /// Skip this many lines back from the end: pages through the history.
    pub offset: Option<u64>,
    /// The visible screen instead of scrollback.
    pub screen: bool,
    /// Keep colours and attributes as ANSI escapes.
    pub ansi: bool,
}

/// A pane's program status (`pane_list`'s `program_status`, 0.48): what
/// OSC 7501, the agent status or the foreground process says. Its fields
/// are as the host sends them (docs/api.md, `pane_list`).
pub fn program_status(p: &PaneInfo) -> Option<&Value> {
    p.extra.get("program_status").filter(|v| !v.is_null())
}

fn decode<T: DeserializeOwned>(tool: &str, v: Value) -> Result<T> {
    serde_json::from_value(v).map_err(|e| Error::Protocol(format!("{tool} result: {e}")))
}

impl Remote {
    /// Whether the host lists `tool` for this device (e.g. `layout_get`,
    /// `git_status`): a host before 0.48, or a lower mode, does not.
    pub async fn supports(&self, tool: &str) -> Result<bool> {
        Ok(self.tool_names().await?.iter().any(|t| t == tool))
    }

    async fn run_json<P: Tool<Output = Value>, T: DeserializeOwned>(&self, args: P) -> Result<T> {
        decode(P::NAME, self.run(args).await?)
    }

    // --- panes ---

    /// Watches `pane` live: a snapshot (size, cursor, ANSI screen and
    /// `scrollback` lines of history), then raw output, resizes and exit.
    /// Read-only devices may watch; watching never resizes the pane. A host
    /// before 0.48 fails with [`Error::VersionMismatch`] ([`is_unsupported`]):
    /// poll [`Remote::pane_read_with`] then.
    pub async fn pane_stream(&self, pane: &str, scrollback: Option<u32>) -> Result<PaneWatch> {
        let mut o = PaneOptions::new(pane);
        if let Some(n) = scrollback {
            o = o.scrollback_lines(n);
        }
        let r = self.transport().pane_stream(o).await;
        // No pane stream on this host or transport (VersionMismatch) is not a
        // lost connection: the caller polls pane_read instead.
        if let Err(e) = &r {
            if !is_unsupported(e) {
                self.report_err(e.clone());
            }
        }
        r
    }

    /// `pane_read` with paging (`offset`) and ANSI attributes (0.48 hosts;
    /// older ones ignore `ansi` and `offset`). A plain scrollback read (no
    /// `screen`, no `ansi`) is sent with `ansi: true` and stripped: a
    /// plain-text one makes candi before 0.54 scroll an idle full-screen
    /// agent to harvest its history ([`crate::remote::plain_of_ansi`]).
    pub async fn pane_read_with(&self, pane: &str, how: &PaneRead) -> Result<String> {
        let plain = !how.screen && !how.ansi;
        let mut a = PaneReadArgs::new(pane);
        a.lines = how.lines;
        a.offset = how.offset;
        a.screen = how.screen.then_some(true);
        a.ansi = (how.ansi || plain).then_some(true);
        let text = self.run(a).await?;
        Ok(if plain { crate::remote::plain_of_ansi(&text) } else { text })
    }

    /// `mark_seen`: one pane, a workspace, or everything (`all`); with
    /// `notifications`, the toasts too.
    pub async fn mark_seen(
        &self,
        pane: Option<&str>,
        workspace: Option<&str>,
        all: bool,
        notifications: bool,
    ) -> Result<Value> {
        let mut a = MarkSeenArgs::new();
        a.pane = pane.map(str::to_owned);
        a.workspace = workspace.map(str::to_owned);
        a.all = all.then_some(true);
        a.notifications = notifications.then_some(true);
        self.run(a).await
    }

    // --- layout ---

    /// `layout_get`: a tab's split tree (directions, ratios, leaf panes, zoom).
    pub async fn layout_get(&self, tab: &str) -> Result<LayoutInfo> {
        self.run(LayoutGetArgs::new(tab)).await
    }

    /// `split_resize`: set the ratio of the split holding `pane`, or move it
    /// by `delta`. Returns the tab's new layout.
    pub async fn split_resize(
        &self,
        pane: &str,
        ratio: Option<f64>,
        delta: Option<f64>,
    ) -> Result<LayoutInfo> {
        let mut a = SplitResizeArgs::new(pane);
        a.ratio = ratio;
        a.delta = delta;
        self.run(a).await
    }

    /// `tab_rename`.
    pub async fn tab_rename(&self, tab: &str, label: &str) -> Result<String> {
        self.run(TabRenameArgs::new(label, tab)).await
    }

    /// `tab_move` to `position` (1 = first).
    pub async fn tab_move(&self, tab: &str, position: u64) -> Result<String> {
        self.run(TabMoveArgs::new(position, tab)).await
    }

    // --- files and git ---

    /// `files_list`: a folder's entries (to `depth`), with git status.
    pub async fn files_list(
        &self,
        path: Option<&str>,
        depth: Option<u64>,
        offset: Option<u64>,
        limit: Option<u64>,
        include_hidden: bool,
    ) -> Result<FileList> {
        let mut a = FilesListArgs::new();
        a.path = path.map(str::to_owned);
        a.depth = depth;
        a.offset = offset;
        a.limit = limit;
        a.include_hidden = include_hidden.then_some(true);
        self.run(a).await
    }

    /// `grep` the project (`fixed`: a plain string, not a regex).
    pub async fn grep(
        &self,
        pattern: &str,
        path: Option<&str>,
        fixed: bool,
        ignore_case: bool,
        max: Option<u64>,
    ) -> Result<GrepResult> {
        let mut a = GrepArgs::new(pattern);
        a.path = path.map(str::to_owned);
        a.fixed = fixed.then_some(true);
        a.ignore_case = ignore_case.then_some(true);
        a.max = max;
        self.run(a).await
    }

    /// `git_status`.
    pub async fn git_status(&self) -> Result<GitStatus> {
        self.run(GitStatusArgs::new()).await
    }

    /// `git_log`: `n` commits from `offset`, optionally of one path.
    pub async fn git_log(&self, n: Option<u64>, offset: Option<u64>, path: Option<&str>) -> Result<GitLog> {
        let mut a = GitLogArgs::new();
        a.n = n;
        a.offset = offset;
        a.path = path.map(str::to_owned);
        self.run(a).await
    }

    /// `git_branches` (`remotes`: remote-tracking ones too).
    pub async fn git_branches(&self, remotes: bool) -> Result<GitBranches> {
        let mut a = GitBranchesArgs::new();
        a.remotes = remotes.then_some(true);
        self.run(a).await
    }

    /// `git_diff`: structured and paged; `against` the index, HEAD, … (the
    /// SDK's [`DiffAgainst`]); next page from [`GitDiff::next_offset`].
    pub async fn git_diff(
        &self,
        against: Option<DiffAgainst>,
        path: Option<&str>,
        offset: Option<u64>,
        max_bytes: Option<u64>,
    ) -> Result<GitDiff> {
        let mut a = GitDiffArgs::new();
        a.against = against;
        a.path = path.map(str::to_owned);
        a.offset = offset;
        a.max_bytes = max_bytes;
        self.run(a).await
    }

    /// `git_stage` (control mode).
    pub async fn git_stage(&self, paths: &[&str]) -> Result<Value> {
        self.run(GitStageArgs::new(paths.iter().copied())).await
    }

    /// `git_unstage` (control mode).
    pub async fn git_unstage(&self, paths: &[&str]) -> Result<Value> {
        self.run(GitUnstageArgs::new(paths.iter().copied())).await
    }

    /// `git_commit` (control mode; the host user confirms).
    pub async fn git_commit(&self, message: &str) -> Result<Value> {
        self.run(GitCommitArgs::new(message)).await
    }

    /// `git_branch_switch` (control mode; confirmed; refuses a dirty tree).
    pub async fn git_branch_switch(&self, branch: &str, create: bool) -> Result<Value> {
        let mut a = GitBranchSwitchArgs::new(branch);
        a.create = create.then_some(true);
        self.run(a).await
    }

    // --- board, host, sessions ---

    /// `review_list`: approvals with their lanes and reviewers.
    pub async fn review_list(&self) -> Result<ReviewQueue> {
        self.run(ReviewListArgs::new()).await
    }

    /// `lease_requests` (0.52): the scoped project's open lease requests,
    /// oldest first. Older hosts: `unsupported` ([`crate::is_unsupported`]).
    pub async fn lease_requests(&self) -> Result<jonggrang_sdk::api::LeaseRequests> {
        self.run(jonggrang_sdk::api::LeaseRequestsArgs::new()).await
    }

    /// `lease_release` (0.52): releases `task`'s lease on `glob` for its
    /// holder, with the agent-side rules: files the task touched are
    /// refused unless `commit` (commits them first; asks a host confirm).
    pub async fn lease_release(&self, task: &str, glob: &str, commit: bool) -> Result<Value> {
        let mut a = jonggrang_sdk::api::LeaseReleaseArgs::new(glob, task);
        if commit {
            a = a.commit(true);
        }
        self.run(a).await
    }

    /// `lease_keep` (0.52): declines lease request `request_id`; the
    /// requester is told `reason`.
    pub async fn lease_keep(&self, request_id: u64, reason: &str) -> Result<Value> {
        self.run(jonggrang_sdk::api::LeaseKeepArgs::new(reason, request_id)).await
    }

    /// `gate_log` (0.49): the end of `task`'s newest gate log; `max_bytes`
    /// defaults to 64 KiB on the host (at most 512 KiB).
    pub async fn gate_log(&self, task: &str, max_bytes: Option<u64>) -> Result<GateLog> {
        let mut a = GateLogArgs::new(task);
        a.max_bytes = max_bytes;
        self.run_json(a).await
    }

    /// `host_info`: host name, jonggrang version, OS, uptime, paired devices.
    pub async fn host_info(&self) -> Result<HostInfo> {
        self.run(HostInfoArgs::new()).await
    }

    /// `session_create`: a new candi session.
    pub async fn session_create(&self, name: &str) -> Result<SessionCreated> {
        self.run(SessionCreateArgs::new(name)).await
    }

    /// `session_rename`.
    pub async fn session_rename(&self, session: &str, name: &str) -> Result<SessionRenamed> {
        self.run(SessionRenameArgs::new(name, session)).await
    }

    /// `session_kill` (always confirmed in control mode); `delete` also
    /// removes its saved state.
    pub async fn session_kill(&self, session: &str, delete: bool) -> Result<SessionKilled> {
        let mut a = SessionKillArgs::new(session);
        a.delete = delete.then_some(true);
        self.run(a).await
    }
}
