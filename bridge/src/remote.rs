//! [`Remote`]: one connected host, with typed snapshot calls and actions.

use std::sync::Arc;

use jonggrang_sdk::api::{
    AgentAddArgs, AgentLaunch, AgentRestartArgs, AgentStopped, MemoryHit, MemoryView, PromptResult, AgentStopArgs, AgentSummary, AgentPromptArgs, BoardStatus,
    DiffArgs, EventsHistoryArgs, FilesReadArgs, MemoryGetArgs, MemorySearchArgs, PaneKeysArgs, PaneList,
    PaneListArgs, PaneSendArgs, ProjectList, ProjectsListArgs, ReviewApproveArgs,
    ReviewRejectArgs, SessionList, SessionListArgs, TabList, TabListArgs, TaskAddArgs,
    TaskCancelArgs, TaskDetail, TaskGetArgs, TaskListArgs, TaskRetryArgs, TaskSummary,
    TeamStatusArgs, Tool, WorkspaceList, WorkspaceListArgs,
};
use jonggrang_sdk::{Error, Result, Value};
use serde::Serialize;
use tokio::sync::mpsc;

use crate::conn::is_connection_error;
use crate::transport::{Transport, TransportKind};

/// The operator tools whose input schema has a `project` argument (0.49
/// `tools/list`, saved in `tests/fixtures/tools_list_049.json`, plus the
/// 0.50 agent tools as the SDK's `api::TOOLS` lists them). On a host
/// with several projects in scope, such a call without `project` is refused
/// with `project_ambiguous`: [`Remote::call`] adds the scoped project to
/// these, and only these (tab_*, workspace_* and pane_list take none). 0.51
/// pane tools take `project` too: a bare pane id then means the pane in the
/// candi session that runs the project (a qualified `<session>/<pane>` wins
/// over it; a 0.50 host ignores it). `pane_list` is left out on purpose:
/// with `project` it lists only that project's session. Typed calls
/// ([`Remote::run`]) fill it from the SDK argument struct's `project` slot.
pub const PROJECT_TOOLS: &[&str] = &[
    "project_open", "team_up", "team_down", "session_move", "team_status", "task_list", "task_get",
    "task_add", "task_cancel", "agent_add", "agent_stop", "agent_restart", "agent_prompt",
    "review_list", "review_approve", "review_reject", "task_retry", "task_revert", "task_import",
    "memory_search", "memory_get", "team_get", "team_set", "layout", "board_hide", "board_show",
    "compact", "branch", "report", "layout_apply", "events_wait", "events_history", "gate_log",
    "diff", "files_read", "files_list", "grep", "git_status", "git_log", "git_branches", "git_diff",
    "git_stage", "git_unstage", "git_commit", "git_branch_switch", "peer_list", "link_list",
    "link_send", "peer_status", "disk_status", "settings_get",
    // 0.50
    "agent_transcript", "agent_prompt_list", "agent_prompt_cancel", "agent_prompt_send_now",
    "agent_interrupt",
    // 0.51
    "pane_read", "pane_send", "pane_keys", "pane_split", "pane_close", "pane_focus", "pane_zoom",
    "split_resize",
    // 0.52
    "lease_requests", "lease_release", "lease_keep",
    // 0.53: candi tools resolve the project's session (older hosts ignore
    // the extra argument and use the connection's own session), and the
    // interactive terminal.
    "workspace_list", "workspace_focus", "workspace_close", "tab_list", "tab_create", "tab_focus",
    "tab_close", "tab_rename", "tab_move", "layout_get", "notify", "notifications", "mark_seen",
    "candi_call", "pane_open_shell", "pane_write", "pane_resize",
];

/// Whether `tool` takes a `project` argument ([`PROJECT_TOOLS`]).
pub fn takes_project(tool: &str) -> bool {
    PROJECT_TOOLS.contains(&tool)
}

/// One connected host. Cheap to clone; clones share the connection. Calls
/// may run at the same time. A call that fails because the connection is
/// gone (closed, revoked, mode changed ...) is also reported to the
/// [`crate::Connection`] that made this `Remote`, which reconnects.
#[derive(Clone)]
pub struct Remote {
    t: Arc<dyn Transport>,
    project: Option<String>,
    health: Option<mpsc::UnboundedSender<Error>>,
    /// What the host offers, read once per connection (clones share it).
    caps: Arc<Caps>,
}

#[derive(Default)]
struct Caps {
    sessions: tokio::sync::OnceCell<bool>,
    /// Whether `pane_write` takes utf8 data byte-exact (host >= 0.53.1):
    /// set from the first `ping` / `host_info` version seen.
    write_utf8: std::sync::OnceLock<bool>,
}

/// Whether `tools/list` definitions show 0.51's cross-session panes:
/// `pane_list`'s input schema has `all_sessions`.
pub fn pane_sessions_in(defs: &[Value]) -> bool {
    defs.iter()
        .find(|t| t.get("name").and_then(Value::as_str) == Some("pane_list"))
        .and_then(|t| t.get("inputSchema").or_else(|| t.get("input_schema")))
        .and_then(|s| s.get("properties"))
        .and_then(|p| p.get("all_sessions"))
        .is_some()
}

impl std::fmt::Debug for Remote {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Remote")
            .field("transport", &self.t.kind())
            .field("project", &self.project)
            .finish()
    }
}

/// Everything a dashboard shows at once ([`Remote::snapshot`]).
#[derive(Debug, Clone, Default, Serialize)]
pub struct Snapshot {
    /// The projects in scope.
    pub projects: ProjectList,
    /// The board of the scoped project (`None` when no project is scoped
    /// and the host has several, or the call failed).
    pub board: Option<BoardStatus>,
    /// candi workspaces.
    pub workspaces: WorkspaceList,
    /// candi tabs.
    pub tabs: TabList,
    /// candi panes.
    pub panes: PaneList,
    /// Calls that failed, `tool: error`: the rest is still shown.
    pub errors: Vec<String>,
}

impl Remote {
    /// A `Remote` over any transport (e.g. a [`crate::MockTransport`]).
    pub fn new(t: Arc<dyn Transport>) -> Self {
        Remote {
            t,
            project: None,
            health: None,
            caps: Arc::default(),
        }
    }

    pub(crate) fn with_health(mut self, tx: mpsc::UnboundedSender<Error>) -> Self {
        self.health = Some(tx);
        self
    }

    /// A handle whose project-scoped calls name `project` (a name from
    /// [`Remote::projects_list`] or a root path) unless a call names one.
    pub fn with_project(&self, project: impl Into<String>) -> Remote {
        Remote {
            project: Some(project.into()),
            ..self.clone()
        }
    }

    /// A handle without a project: the host picks the only one in scope.
    pub fn unscoped(&self) -> Remote {
        Remote {
            project: None,
            ..self.clone()
        }
    }

    /// The project set with [`Remote::with_project`].
    pub fn project(&self) -> Option<&str> {
        self.project.as_deref()
    }

    /// How the host is reached.
    pub fn transport_kind(&self) -> TransportKind {
        self.t.kind()
    }

    /// The transport (escape hatch).
    pub fn transport(&self) -> &Arc<dyn Transport> {
        &self.t
    }

    /// Whether the host pushes events ([`crate::Remote::subscribe`] then
    /// needs no long-poll; 0.48 iroh/lite, 0.52 stdio).
    pub fn pushes_events(&self) -> bool {
        self.t.pushes_events()
    }

    /// Records the host's jonggrang version (from `ping` / `host_info`) for
    /// the per-connection choices that depend on it. First one wins.
    pub(crate) fn note_host_version(&self, version: &str) {
        let _ = self.caps.write_utf8.set(crate::terminal::writes_utf8_exact(version));
    }

    /// Whether this host's `pane_write` takes utf8 as is, when known yet.
    pub(crate) fn known_write_utf8(&self) -> Option<bool> {
        self.caps.write_utf8.get().copied()
    }

    /// Reports a connection error to the owning connection; returns it.
    pub(crate) fn report_err(&self, e: Error) -> Error {
        if let (true, Some(tx)) = (is_connection_error(&e), &self.health) {
            let _ = tx.send(e.clone());
        }
        e
    }

    fn report<T>(&self, r: Result<T>) -> Result<T> {
        if let (Err(e), Some(tx)) = (&r, &self.health) {
            if is_connection_error(e) {
                let _ = tx.send(e.clone());
            }
        }
        r
    }

    /// Runs one tool from its SDK argument struct and decodes its typed
    /// result. Fills `project` from [`Remote::with_project`] when unset.
    pub async fn run<P: Tool>(&self, args: P) -> Result<P::Output> {
        P::decode(self.run_text(args).await?)
    }

    /// As [`Remote::run`], returning the tool's raw result text.
    async fn run_text<P: Tool>(&self, mut args: P) -> Result<String> {
        if let (Some(slot), Some(p)) = (args.project_slot(), &self.project) {
            if slot.is_none() {
                *slot = Some(p.clone());
            }
        }
        let v = serde_json::to_value(&args).map_err(|e| Error::Invalid(e.to_string()))?;
        self.report(self.t.call_text(P::NAME, v).await)
    }

    /// Calls any tool by name; its text parsed as JSON (a JSON string when
    /// it is not JSON). Adds `project` when set, the tool takes one
    /// ([`takes_project`]) and the arguments lack it.
    pub async fn call(&self, tool: &str, mut args: Value) -> Result<Value> {
        if let (Some(p), Value::Object(m), true) = (&self.project, &mut args, takes_project(tool)) {
            m.entry("project").or_insert_with(|| Value::String(p.clone()));
        }
        let text = self.report(self.t.call_text(tool, args).await)?;
        Ok(serde_json::from_str(&text).unwrap_or(Value::String(text)))
    }

    /// A liveness check.
    pub async fn ping(&self) -> Result<()> {
        self.report(self.t.ping().await)
    }

    /// The tool names this device may call (they depend on its mode).
    pub async fn tool_names(&self) -> Result<Vec<String>> {
        self.report(self.t.tool_names().await)
    }

    /// Closes the connection.
    pub async fn close(&self) {
        self.t.close().await
    }

    // --- snapshots ---

    /// `projects_list`.
    pub async fn projects_list(&self) -> Result<ProjectList> {
        self.run(ProjectsListArgs::new()).await
    }

    /// `session_list`.
    pub async fn session_list(&self) -> Result<SessionList> {
        self.run(SessionListArgs::new()).await
    }

    /// `team_status`: the scoped project's board (tasks, agents, leases, approvals).
    pub async fn team_status(&self) -> Result<BoardStatus> {
        self.run(TeamStatusArgs::new()).await
    }

    /// `team_status` as the app's JSON: the typed [`BoardStatus`] plus
    /// `needs_input.pending` (0.53: stacked permission prompts), which the
    /// SDK's `NeedsInput` drops (API_GAPS 50), copied back from the host's
    /// text per agent id.
    pub async fn team_status_json(&self) -> Result<Value> {
        let text = self.run_text(TeamStatusArgs::new()).await?;
        let board = TeamStatusArgs::decode(text.clone())?;
        let mut v = serde_json::to_value(&board).map_err(|e| Error::Invalid(e.to_string()))?;
        restore_needs_input_pending(&mut v, &text);
        Ok(v)
    }

    /// `task_list`, optionally by status (`queued`, `review`, `approval`, ...).
    pub async fn task_list(&self, status: Option<&str>) -> Result<Vec<TaskSummary>> {
        let mut a = TaskListArgs::new();
        if let Some(s) = status {
            a = a.status(s);
        }
        // Hosts before 0.52 answer an empty list with the plain text "no
        // tasks" (API_GAPS.txt item 24); 0.52 answers `[]`.
        let text = self.run_text(a).await?;
        if text.trim() == "no tasks" {
            return Ok(Vec::new());
        }
        TaskListArgs::decode(text)
    }

    /// `task_get`.
    pub async fn task_get(&self, id: &str) -> Result<TaskDetail> {
        self.run(TaskGetArgs::new(id)).await
    }

    /// The agents of the scoped project (from `team_status`).
    pub async fn agents(&self) -> Result<Vec<AgentSummary>> {
        Ok(self.team_status().await?.agents)
    }

    /// Tasks awaiting approval (`task_list` with status `approval`).
    pub async fn reviews(&self) -> Result<Vec<TaskSummary>> {
        self.task_list(Some("approval")).await
    }

    /// `workspace_list`.
    pub async fn workspace_list(&self) -> Result<WorkspaceList> {
        self.run(WorkspaceListArgs::new()).await
    }

    /// `tab_list`, optionally of one workspace.
    pub async fn tab_list(&self, workspace: Option<&str>) -> Result<TabList> {
        let mut a = TabListArgs::new();
        if let Some(w) = workspace {
            a = a.workspace(w);
        }
        self.run(a).await
    }

    /// `pane_list` of the operator's own candi session, optionally of one
    /// workspace. Never names the scoped project (a 0.51 host would list
    /// that project's session instead).
    pub async fn pane_list(&self, workspace: Option<&str>) -> Result<PaneList> {
        let mut a = PaneListArgs::new();
        if let Some(w) = workspace {
            a = a.workspace(w);
        }
        self.unscoped().run(a).await
    }

    /// Whether the host lists the panes of every candi session in its scope
    /// (0.51: `pane_list` takes `all_sessions`; panes carry `session` and
    /// `qualified_id`; pane tools take `<session>/<pane>`). Read from
    /// `tools/list` once per connection; false when it cannot say.
    pub async fn pane_sessions(&self) -> Result<bool> {
        let t = self.t.clone();
        let health = self.clone();
        self.caps
            .sessions
            .get_or_try_init(|| async move {
                let defs = health.report(t.tools().await)?;
                Ok(pane_sessions_in(&defs))
            })
            .await
            .copied()
    }

    /// Every pane this connection can reach: on a 0.51 host
    /// ([`Remote::pane_sessions`]) `pane_list {all_sessions: true}` (every
    /// session in scope, the own one first, `unreachable` naming the ones
    /// it could not reach), else the own session's `pane_list`.
    pub async fn panes(&self) -> Result<PaneList> {
        if !self.pane_sessions().await? {
            return self.pane_list(None).await;
        }
        self.unscoped().run(PaneListArgs::new().all_sessions(true)).await
    }

    /// `pane_read`: the pane's recent text (plain, no ANSI attributes);
    /// `screen` for the visible screen instead of scrollback lines. A
    /// scrollback read goes out as `ansi: true` and is stripped here: on a
    /// host before 0.54 a plain-text scrollback read makes candi scroll an
    /// idle full-screen agent (pi, Claude Code) up and back down to harvest
    /// its history, which jumps every view of it ([`plain_of_ansi`]).
    pub async fn pane_read(&self, pane: &str, lines: Option<u64>, screen: bool) -> Result<String> {
        let how = crate::tools::PaneRead { lines, screen, ..Default::default() };
        self.pane_read_with(pane, &how).await
    }

    /// `diff`: the working-tree diff, or one task's.
    pub async fn diff(&self, task: Option<&str>, max_bytes: Option<u64>) -> Result<String> {
        let mut a = DiffArgs::new();
        if let Some(t) = task {
            a = a.task(t);
        }
        if let Some(n) = max_bytes {
            a = a.max_bytes(n);
        }
        self.run(a).await
    }

    /// `files_read`: a file of the project, size-limited.
    pub async fn files_read(&self, path: &str, max_bytes: Option<u64>) -> Result<String> {
        let mut a = FilesReadArgs::new(path);
        if let Some(n) = max_bytes {
            a = a.max_bytes(n);
        }
        self.run(a).await
    }

    /// `memory_search` by words and/or a path.
    pub async fn memory_search(
        &self,
        query: Option<&str>,
        path: Option<&str>,
        limit: Option<u64>,
    ) -> Result<Vec<MemoryHit>> {
        let mut a = MemorySearchArgs::new();
        if let Some(q) = query {
            a = a.query(q);
        }
        if let Some(p) = path {
            a = a.path(p);
        }
        if let Some(n) = limit {
            a = a.limit(n);
        }
        self.run(a).await
    }

    /// `memory_get`.
    pub async fn memory_get(&self, id: &str) -> Result<MemoryView> {
        self.run(MemoryGetArgs::new(id)).await
    }

    /// Projects, the board, workspaces, tabs and panes at once. A failing
    /// call is listed in [`Snapshot::errors`]; a connection error fails it all.
    pub async fn snapshot(&self) -> Result<Snapshot> {
        let (projects, board, workspaces, tabs, panes) = tokio::join!(
            self.projects_list(),
            self.team_status(),
            self.workspace_list(),
            self.tab_list(None),
            self.panes(),
        );
        let mut s = Snapshot::default();
        let mut errors = Vec::new();
        fn take<T: Default>(errors: &mut Vec<String>, tool: &str, r: Result<T>) -> Result<T> {
            match r {
                Ok(v) => Ok(v),
                Err(e) if is_connection_error(&e) => Err(e),
                Err(e) => {
                    errors.push(format!("{tool}: {e}"));
                    Ok(T::default())
                }
            }
        }
        s.projects = take(&mut errors, "projects_list", projects)?;
        s.board = match board {
            Ok(b) => Some(b),
            Err(e) if is_connection_error(&e) => return Err(e),
            Err(e) => {
                errors.push(format!("team_status: {e}"));
                None
            }
        };
        s.workspaces = take(&mut errors, "workspace_list", workspaces)?;
        s.tabs = take(&mut errors, "tab_list", tabs)?;
        s.panes = take(&mut errors, "pane_list", panes)?;
        s.errors = errors;
        Ok(s)
    }

    // --- actions ---

    /// `task_add` from its SDK argument struct (`TaskAddArgs::new(title).goal(..)…`).
    pub async fn task_add(&self, task: TaskAddArgs) -> Result<String> {
        self.run(task).await
    }

    /// `task_cancel`.
    pub async fn task_cancel(
        &self,
        task: &str,
        reason: &str,
        replaced_by: Option<&str>,
    ) -> Result<String> {
        let mut a = TaskCancelArgs::new(reason, task);
        if let Some(r) = replaced_by {
            a = a.replaced_by(r);
        }
        self.run(a).await
    }

    /// `task_retry`.
    pub async fn task_retry(&self, task: &str) -> Result<TaskDetail> {
        self.run(TaskRetryArgs::new(task)).await
    }

    /// `agent_add` from its SDK argument struct (`AgentAddArgs::new().role("worker")…`).
    pub async fn agent_add(&self, agent: AgentAddArgs) -> Result<AgentLaunch> {
        self.run(agent).await
    }

    /// `agent_stop`.
    pub async fn agent_stop(&self, agent: &str) -> Result<AgentStopped> {
        self.run(AgentStopArgs::new(agent)).await
    }

    /// `agent_restart`.
    pub async fn agent_restart(&self, agent: &str) -> Result<AgentLaunch> {
        self.run(AgentRestartArgs::new(agent)).await
    }

    /// `agent_prompt`; `wait` seconds for the agent's reply (`None`: don't wait).
    pub async fn agent_prompt(&self, agent: &str, text: &str, wait: Option<u64>) -> Result<PromptResult> {
        let mut a = AgentPromptArgs::new(agent, text);
        if let Some(w) = wait {
            a = a.wait(w);
        }
        self.run(a).await
    }

    /// `review_approve`.
    pub async fn review_approve(&self, task: &str, note: Option<&str>) -> Result<String> {
        let mut a = ReviewApproveArgs::new(task);
        if let Some(n) = note {
            a = a.note(n);
        }
        self.run(a).await
    }

    /// `review_reject`.
    pub async fn review_reject(&self, task: &str, reason: &str) -> Result<String> {
        self.run(ReviewRejectArgs::new(reason, task)).await
    }

    /// `pane_send`: types `text`, then Enter when `enter`. `enter` always goes
    /// out: the host presses Enter when it is missing ("Enter unless
    /// `enter: false`"), which would submit every batch of typed text.
    pub async fn pane_send(&self, pane: &str, text: &str, enter: bool) -> Result<String> {
        self.run(PaneSendArgs::new(pane, text).enter(enter)).await
    }

    /// `pane_keys`: named keys (`ctrl+c`, `enter`, `up`, ...).
    pub async fn pane_keys(&self, pane: &str, keys: &[&str]) -> Result<String> {
        self.run(PaneKeysArgs::new(keys.iter().copied(), pane)).await
    }

    /// When each recent task was claimed and finished, and its commit, from
    /// the project's `events_history` (API_GAPS 36, 40): team_status and
    /// task_get carry none of these. Newest [`TASK_LEDGER_HISTORY`] events only.
    pub async fn task_ledger(&self) -> Result<Vec<TaskLedger>> {
        let args = EventsHistoryArgs::new().kinds(TASK_LEDGER_KINDS).n(TASK_LEDGER_HISTORY);
        let v = self.run(args).await?;
        Ok(task_ledger(&v))
    }
}

/// The event kinds [`Remote::task_ledger`] reads (exact kinds, see
/// `confirms::CONFIRM_KINDS`).
pub const TASK_LEDGER_KINDS: [&str; 4] = ["task.claimed", "task.done", "task.approval", "task.review"];

/// How many recent task events [`Remote::task_ledger`] reads (the host's maximum).
pub const TASK_LEDGER_HISTORY: u64 = 500;

/// One task as its ledger events tell it. Times are Unix seconds.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct TaskLedger {
    pub task: String,
    /// Its latest `task.claimed`.
    pub claimed_at: Option<f64>,
    /// Who claimed it then (agent id).
    pub claimed_by: Option<String>,
    /// Its latest passed gate (`task.done` / `task.approval`).
    pub done_at: Option<f64>,
    /// The short hash of the commit that gate made (`data.commit`).
    pub commit: Option<String>,
}

/// Unix seconds from a ledger `at`: a number, or an RFC 3339 UTC time
/// (`2026-12-29T06:49:32Z`, fractions and `+00:00` allowed).
pub fn ledger_time(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    let s = v.as_str()?;
    let num = |a: usize, b: usize| s.get(a..b)?.parse::<i64>().ok();
    let (y, mo, d, h, mi, sec) = (num(0, 4)?, num(5, 7)?, num(8, 10)?, num(11, 13)?, num(14, 16)?, num(17, 19)?);
    let frac = s
        .get(19..)
        .filter(|r| r.starts_with('.'))
        .map(|r| r[1..].chars().take_while(char::is_ascii_digit).collect::<String>())
        .and_then(|f| format!("0.{f}").parse::<f64>().ok())
        .unwrap_or(0.0);
    // Days from the civil date (Howard Hinnant's algorithm).
    let y2 = if mo <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some((days * 86_400 + h * 3600 + mi * 60 + sec) as f64 + frac)
}

/// Reduces `events_history` (oldest first) to one [`TaskLedger`] per task,
/// in the order tasks first appear. A later claim clears the earlier finish.
pub fn task_ledger(events: &Value) -> Vec<TaskLedger> {
    let list = events.get("events").and_then(Value::as_array).or_else(|| events.as_array());
    let mut out: Vec<TaskLedger> = vec![];
    for e in list.into_iter().flatten() {
        let Some(task) = e.get("task").and_then(Value::as_str).filter(|t| !t.is_empty()) else { continue };
        let at = e.get("at").and_then(ledger_time);
        let i = match out.iter().position(|t| t.task == task) {
            Some(i) => i,
            None => {
                out.push(TaskLedger { task: task.to_string(), ..Default::default() });
                out.len() - 1
            }
        };
        let t = &mut out[i];
        match e.get("kind").and_then(Value::as_str) {
            Some("task.claimed") => {
                t.claimed_at = at;
                t.claimed_by = e.get("agent").and_then(Value::as_str).map(str::to_string);
                t.done_at = None;
                t.commit = None;
            }
            Some("task.done") | Some("task.approval") => {
                t.done_at = at;
                if let Some(c) = e.pointer("/data/commit").and_then(Value::as_str).filter(|c| !c.is_empty()) {
                    t.commit = Some(c.to_string());
                }
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod task_ledger_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_numbers_and_rfc3339() {
        assert_eq!(ledger_time(&json!(1798786100)), Some(1798786100.0));
        assert_eq!(ledger_time(&json!("1970-01-01T00:00:00Z")), Some(0.0));
        assert_eq!(ledger_time(&json!("2026-12-29T06:49:32Z")), Some(1798526972.0));
        assert_eq!(ledger_time(&json!("2026-12-29T06:49:32.5+00:00")), Some(1798526972.5));
        assert_eq!(ledger_time(&json!("soon")), None);
    }

    #[test]
    fn keeps_latest_claim_and_commit_per_task() {
        let v = json!({"events": [
            {"kind": "task.claimed", "task": "a", "agent": "a2", "at": 100},
            {"kind": "task.review", "task": "a", "at": 150},
            {"kind": "task.claimed", "task": "a", "agent": "a3", "at": 200},
            {"kind": "task.claimed", "task": "b", "agent": "a4", "at": 210},
            {"kind": "task.approval", "task": "a", "at": 300, "data": {"commit": "9f2c3e1", "gate_run": "here"}},
            {"kind": "task.done", "task": "a", "at": 400, "data": {"commit": "9f2c3e1", "approved_by": "a5"}},
            {"kind": "task.done", "agent": "a2", "at": 500}
        ]});
        let l = task_ledger(&v);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0], TaskLedger { task: "a".into(), claimed_at: Some(200.0), claimed_by: Some("a3".into()), done_at: Some(400.0), commit: Some("9f2c3e1".into()) });
        assert_eq!(l[1].claimed_at, Some(210.0));
        assert_eq!(l[1].commit, None);
    }
}

/// Copies each agent's `needs_input.pending` from the host's `team_status`
/// text into `board` (the serialized [`BoardStatus`]), matched by agent id.
/// A text that is not JSON, or agents without it, change nothing.
pub fn restore_needs_input_pending(board: &mut Value, host_text: &str) {
    let Ok(raw) = serde_json::from_str::<Value>(host_text) else {
        return;
    };
    let pending: std::collections::HashMap<&str, &Value> = raw["agents"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| {
            let p = a.get("needs_input")?.get("pending")?;
            p.is_u64().then_some((a.get("id")?.as_str()?, p))
        })
        .collect();
    if pending.is_empty() {
        return;
    }
    for a in board["agents"].as_array_mut().into_iter().flatten() {
        let Some(p) = a["id"].as_str().and_then(|id| pending.get(id)) else {
            continue;
        };
        if let Some(n) = a.get_mut("needs_input").and_then(Value::as_object_mut) {
            n.insert("pending".into(), (*p).clone());
        }
    }
}

/// `text` (a `pane_read {ansi: true}` reply) as the plain-text read gives
/// it: escape sequences (CSI, OSC, DCS/SOS/PM/APC and two-byte escapes)
/// removed and each line's trailing spaces trimmed.
///
/// Why [`Remote::pane_read`] never sends a plain-text scrollback read: on
/// jonggrang 0.53 and older, the operator asks candi for `lines + 256` rows
/// of `recent` text, and candi answers a text read of an idle full-screen
/// agent with mouse reporting (pi, Claude Code full screen) by sending it
/// wheel events to scroll its history into view and back (one read: 43
/// repaints, 103 KB). An ANSI read, a `screen` read and the pane stream never
/// do that (jonggrang2 0.54 made the harvest a `scroll_history` opt-in).
pub(crate) fn plain_of_ansi(text: &str) -> String {
    const ESC: char = '\u{1b}';
    let mut out = String::with_capacity(text.len());
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        if c != ESC {
            out.push(c);
            continue;
        }
        match it.next() {
            // CSI: parameters and intermediates, then one final byte.
            Some('[') => {
                for c in it.by_ref() {
                    if ('\u{40}'..='\u{7e}').contains(&c) {
                        break;
                    }
                }
            }
            // OSC (BEL or ST ends it), DCS, SOS, PM, APC (ST ends them).
            Some(k @ (']' | 'P' | 'X' | '^' | '_')) => {
                while let Some(c) = it.next() {
                    if k == ']' && c == '\u{7}' {
                        break;
                    }
                    if c == ESC && it.peek() == Some(&'\\') {
                        it.next();
                        break;
                    }
                }
            }
            // nF: intermediates, then a final byte (charset designations).
            Some(c) if ('\u{20}'..='\u{2f}').contains(&c) => {
                for c in it.by_ref() {
                    if !('\u{20}'..='\u{2f}').contains(&c) {
                        break;
                    }
                }
            }
            // A two-byte escape (ESC 7, ESC =, ...) or a lone ESC at the end.
            _ => {}
        }
    }
    let mut plain = String::with_capacity(out.len());
    for (i, line) in out.split('\n').enumerate() {
        if i > 0 {
            plain.push('\n');
        }
        plain.push_str(line.trim_end_matches(' '));
    }
    plain
}

#[cfg(test)]
mod plain_tests {
    use super::plain_of_ansi;

    #[test]
    fn strips_escapes_and_trailing_pad() {
        let ansi = "\u{1b}[1;38;2;1;2;3mpi\u{1b}[0m ready   \n\u{1b}]8;;https://x\u{7}link\u{1b}]8;;\u{1b}\\ \u{1b}(Bok\u{1b}=\n\u{1b}Pq#0\u{1b}\\end\u{1b}";
        assert_eq!(plain_of_ansi(ansi), "pi ready\nlink ok\nend");
    }

    #[test]
    fn plain_text_is_unchanged() {
        let t = "$ cargo test\n   Compiling app v0.1.0\n\n\u{2502} wide \u{6f22}\u{5b57}\ttab";
        assert_eq!(plain_of_ansi(t), t);
    }
}
