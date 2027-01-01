//! [`Remote`]: one connected host, with typed snapshot calls and actions.

use std::sync::Arc;

use jonggrang_sdk::api::{
    AgentAddArgs, AgentLaunch, AgentRestartArgs, AgentStopped, MemoryHit, MemoryView, PromptResult, AgentStopArgs, AgentSummary, AgentPromptArgs, BoardStatus,
    DiffArgs, FilesReadArgs, MemoryGetArgs, MemorySearchArgs, PaneKeysArgs, PaneList,
    PaneListArgs, PaneReadArgs, PaneSendArgs, ProjectList, ProjectsListArgs, ReviewApproveArgs,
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
/// these, and only these (pane_*, tab_*, workspace_* take none). Typed calls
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

    /// `task_list`, optionally by status (`queued`, `review`, `approval`, ...).
    pub async fn task_list(&self, status: Option<&str>) -> Result<Vec<TaskSummary>> {
        let mut a = TaskListArgs::new();
        if let Some(s) = status {
            a = a.status(s);
        }
        // An empty list comes back as the plain text "no tasks", not `[]`
        // (API_GAPS.txt item 24); the SDK's decoder rejects it.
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

    /// `pane_list`, optionally of one workspace.
    pub async fn pane_list(&self, workspace: Option<&str>) -> Result<PaneList> {
        let mut a = PaneListArgs::new();
        if let Some(w) = workspace {
            a = a.workspace(w);
        }
        self.run(a).await
    }

    /// `pane_read`: the pane's recent text (plain, no ANSI attributes);
    /// `screen` for the visible screen instead of scrollback lines.
    pub async fn pane_read(&self, pane: &str, lines: Option<u64>, screen: bool) -> Result<String> {
        let mut a = PaneReadArgs::new(pane);
        if let Some(n) = lines {
            a = a.lines(n);
        }
        if screen {
            a = a.screen(true);
        }
        self.run(a).await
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
            self.pane_list(None),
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

    /// `pane_send`: types `text`, then Enter when `enter`.
    pub async fn pane_send(&self, pane: &str, text: &str, enter: bool) -> Result<String> {
        let mut a = PaneSendArgs::new(pane, text);
        if enter {
            a = a.enter(true);
        }
        self.run(a).await
    }

    /// `pane_keys`: named keys (`ctrl+c`, `enter`, `up`, ...).
    pub async fn pane_keys(&self, pane: &str, keys: &[&str]) -> Result<String> {
        self.run(PaneKeysArgs::new(keys.iter().copied(), pane)).await
    }
}
