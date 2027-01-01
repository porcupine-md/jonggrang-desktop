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
        Error::Tool { message, code, .. } => {
            matches!(code.as_deref(), Some("unknown_tool"))
                || message.starts_with("unknown tool")
        }
        Error::Rpc { code, .. } => *code == -32601,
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

/// `host_info`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct HostInfo {
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub version: String,
    /// The jonggrang binary's canonical path (0.50; `None` before).
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub os: String,
    #[serde(default)]
    pub arch: String,
    /// `None` where the OS does not say (Linux only in 0.48).
    #[serde(default)]
    pub uptime_secs: Option<u64>,
    #[serde(default)]
    pub mode: Option<String>,
    /// This device, as the host names it (control and full mode).
    #[serde(default)]
    pub device: Option<String>,
    /// The other paired devices (control and full mode).
    #[serde(default)]
    pub paired_devices: Vec<String>,
    /// `harness_status` summarised (0.50): as the host sends it.
    #[serde(default)]
    pub harnesses: Option<Value>,
}

/// `gate_log`: the end of a task's newest gate log (0.49). A task whose
/// gate never ran answers `no gate log for task …` as an error.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GateLog {
    #[serde(default)]
    pub task: String,
    /// The log file on the host.
    #[serde(default)]
    pub path: String,
    /// The log's full size.
    #[serde(default)]
    pub bytes: u64,
    /// Only the end is in `text` (cut at a line start).
    #[serde(default)]
    pub truncated: bool,
    /// The log text, secrets redacted.
    #[serde(default)]
    pub text: String,
}

/// One entry of `files_list`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FileEntry {
    pub path: String,
    #[serde(default)]
    pub name: String,
    /// `file`, `dir` or `symlink`.
    #[serde(default, rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub mtime: Option<i64>,
    /// git's two-letter status (`" M"`, `"??"` …).
    #[serde(default)]
    pub git: Option<String>,
    /// A folder holding a change.
    #[serde(default)]
    pub git_changed: bool,
}

/// `files_list`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FileList {
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub depth: u64,
    #[serde(default)]
    pub total: u64,
    #[serde(default)]
    pub offset: u64,
    #[serde(default)]
    pub entries: Vec<FileEntry>,
    #[serde(default)]
    pub next_offset: Option<u64>,
    /// The walk stopped at 20000 entries.
    #[serde(default)]
    pub capped: bool,
}

/// One `grep` match.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GrepMatch {
    pub path: String,
    pub line: u64,
    #[serde(default)]
    pub text: String,
}

/// `grep`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GrepResult {
    #[serde(default)]
    pub pattern: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub matches: Vec<GrepMatch>,
    /// More matches than `max`.
    #[serde(default)]
    pub truncated: bool,
}

/// A changed path in [`GitStatus`].
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitChange {
    pub path: String,
    /// modified, added, deleted, renamed, copied or typechange.
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub from: Option<String>,
}

/// `git_status`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitStatus {
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub detached: bool,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub upstream: Option<String>,
    #[serde(default)]
    pub ahead: u64,
    #[serde(default)]
    pub behind: u64,
    #[serde(default)]
    pub staged: Vec<GitChange>,
    #[serde(default)]
    pub unstaged: Vec<GitChange>,
    #[serde(default)]
    pub untracked: Vec<String>,
    #[serde(default)]
    pub conflicted: Vec<String>,
}

/// One commit of `git_log`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitCommit {
    pub commit: String,
    #[serde(default)]
    pub short: String,
    #[serde(default)]
    pub author: String,
    /// Author date, ISO 8601.
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub parents: Vec<String>,
    #[serde(default)]
    pub subject: String,
}

/// `git_log`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitLog {
    #[serde(default)]
    pub offset: u64,
    #[serde(default)]
    pub commits: Vec<GitCommit>,
    #[serde(default)]
    pub next_offset: Option<u64>,
}

/// One branch of `git_branches`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitBranch {
    pub name: String,
    #[serde(default)]
    pub remote: bool,
    #[serde(default)]
    pub current: bool,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub upstream: Option<String>,
    #[serde(default)]
    pub upstream_gone: bool,
    #[serde(default)]
    pub ahead: u64,
    #[serde(default)]
    pub behind: u64,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
}

/// `git_branches`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitBranches {
    /// `None` when detached.
    #[serde(default)]
    pub current: Option<String>,
    #[serde(default)]
    pub branches: Vec<GitBranch>,
}

/// A hunk of a [`GitDiffFile`].
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitHunk {
    #[serde(default)]
    pub header: String,
    #[serde(default)]
    pub old_start: u64,
    #[serde(default)]
    pub old_lines: u64,
    #[serde(default)]
    pub new_start: u64,
    #[serde(default)]
    pub new_lines: u64,
    /// Each keeps its ` `/`+`/`-` prefix.
    #[serde(default)]
    pub lines: Vec<String>,
}

/// One file of `git_diff`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitDiffFile {
    pub path: String,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub binary: bool,
    #[serde(default)]
    pub additions: u64,
    #[serde(default)]
    pub deletions: u64,
    #[serde(default)]
    pub hunks: Vec<GitHunk>,
    #[serde(default)]
    pub truncated: bool,
}

/// `git_diff`: one page of whole files.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GitDiff {
    #[serde(default)]
    pub against: Option<String>,
    #[serde(default)]
    pub total_files: u64,
    #[serde(default)]
    pub offset: u64,
    #[serde(default)]
    pub files: Vec<GitDiffFile>,
    #[serde(default)]
    pub next_offset: Option<u64>,
}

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
    /// older ones ignore `ansi` and `offset`).
    pub async fn pane_read_with(&self, pane: &str, how: &PaneRead) -> Result<String> {
        let mut a = PaneReadArgs::new(pane);
        a.lines = how.lines;
        a.offset = how.offset;
        a.screen = how.screen.then_some(true);
        a.ansi = how.ansi.then_some(true);
        self.run(a).await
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
        self.run_json(a).await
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
        self.run_json(a).await
    }

    /// `git_status`.
    pub async fn git_status(&self) -> Result<GitStatus> {
        self.run_json(GitStatusArgs::new()).await
    }

    /// `git_log`: `n` commits from `offset`, optionally of one path.
    pub async fn git_log(&self, n: Option<u64>, offset: Option<u64>, path: Option<&str>) -> Result<GitLog> {
        let mut a = GitLogArgs::new();
        a.n = n;
        a.offset = offset;
        a.path = path.map(str::to_owned);
        self.run_json(a).await
    }

    /// `git_branches` (`remotes`: remote-tracking ones too).
    pub async fn git_branches(&self, remotes: bool) -> Result<GitBranches> {
        let mut a = GitBranchesArgs::new();
        a.remotes = remotes.then_some(true);
        self.run_json(a).await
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
        self.run_json(a).await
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
        self.run_json(HostInfoArgs::new()).await
    }

    /// `session_create`: a new candi session.
    pub async fn session_create(&self, name: &str) -> Result<Value> {
        self.run(SessionCreateArgs::new(name)).await
    }

    /// `session_rename`.
    pub async fn session_rename(&self, session: &str, name: &str) -> Result<Value> {
        self.run(SessionRenameArgs::new(name, session)).await
    }

    /// `session_kill` (always confirmed in control mode); `delete` also
    /// removes its saved state.
    pub async fn session_kill(&self, session: &str, delete: bool) -> Result<Value> {
        let mut a = SessionKillArgs::new(session);
        a.delete = delete.then_some(true);
        self.run(a).await
    }
}
