//! Events as typed enums, and a subscription that follows `events_wait`'s
//! cursor and reports a reset (the UI should then re-fetch its snapshot).

use std::sync::{Arc, Mutex};

use jonggrang_sdk::api::{
    AgentSummary, BoardStatus, EventsWaitArgs, LeaseInfo, NeedsInput as AgentNeedsInput, TaskSummary,
};
use jonggrang_sdk::{Error, Result, Value};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;

use crate::remote::Remote;

/// What happened to a candi object (`created`, `closed`, ...).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CandiAction {
    Created,
    Closed,
    Focused,
    Renamed,
    /// A suffix this bridge does not know yet.
    Other(String),
}

impl CandiAction {
    fn parse(s: &str) -> Self {
        match s {
            "created" => CandiAction::Created,
            "closed" => CandiAction::Closed,
            "focused" => CandiAction::Focused,
            "renamed" => CandiAction::Renamed,
            o => CandiAction::Other(o.to_owned()),
        }
    }
}

/// The ledger family of a [`LedgerEvent`] (its kind's prefix).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LedgerFamily {
    Task,
    Review,
    Agent,
    Lease,
    Operator,
}

/// A board event from a project's ledger (`task.done`, `review.approved`,
/// `agent.start`, `lease.released`, `operator.call`, ...).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LedgerEvent {
    /// The prefix of `kind`.
    pub family: LedgerFamily,
    /// The rest of `kind`, e.g. `done` for `task.done`.
    pub action: String,
    /// The full kind.
    pub kind: String,
    /// The project root.
    pub project: Option<String>,
    /// The ledger sequence number.
    pub seq: Option<u64>,
    /// When (RFC 3339).
    pub at: Option<String>,
    /// The task involved.
    pub task: Option<String>,
    /// The agent involved.
    pub agent: Option<String>,
    /// Extra data of the event, as the host sends it.
    pub data: Option<Value>,
    /// `data.delta` (0.48 hosts, task/review/agent/lease events): the state
    /// the event left behind. With it, [`apply_delta`] patches the board
    /// instead of re-fetching `team_status`.
    pub delta: Option<LedgerDelta>,
}

/// `data.delta` of a ledger event.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct LedgerDelta {
    /// The task after the event; `Some(None)` when it was deleted; `None`
    /// when the event names no task.
    #[serde(default, deserialize_with = "some_or_null")]
    pub task: Option<Option<DeltaTask>>,
    /// That task's leases now (replace the task's old ones).
    #[serde(default)]
    pub leases: Option<Vec<DeltaLease>>,
    /// The agent after the event, when it names one.
    #[serde(default)]
    pub agent: Option<DeltaAgent>,
}

fn some_or_null<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<Option<DeltaTask>>, D::Error> {
    Option::<DeltaTask>::deserialize(d).map(Some)
}

/// A task in a [`LedgerDelta`].
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct DeltaTask {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub assignee: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub paths: Vec<String>,
    #[serde(default)]
    pub deps: Vec<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

/// A lease in a [`LedgerDelta`].
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct DeltaLease {
    pub glob: String,
    #[serde(default)]
    pub holder: Option<String>,
    #[serde(default)]
    pub acquired_at: Option<String>,
}

/// An agent in a [`LedgerDelta`].
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct DeltaAgent {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub pane_id: Option<String>,
    #[serde(default)]
    pub context_used: Option<f64>,
    #[serde(default)]
    pub last_seen: Option<i64>,
}

/// Patches `board` with a ledger event's [`LedgerDelta`]. False when the
/// event has no delta (a host before 0.48, or an `operator.*` event that
/// does not change the board): re-fetch `team_status` then if
/// [`Event::touches_board`].
pub fn apply_delta(board: &mut BoardStatus, ev: &LedgerEvent) -> bool {
    let Some(d) = &ev.delta else { return false };
    let task_id = match &d.task {
        Some(Some(t)) => Some(t.id.clone()),
        _ => ev.task.clone(),
    };
    match &d.task {
        Some(Some(t)) => {
            let deps = (!t.deps.is_empty()).then(|| t.deps.clone());
            match board.tasks.iter_mut().find(|x| x.id == t.id) {
                Some(x) => {
                    x.title = t.title.clone();
                    x.status = t.status.clone();
                    x.assignee = t.assignee.clone();
                    x.deps = deps;
                }
                None => {
                    let mut x = TaskSummary::default();
                    x.id = t.id.clone();
                    x.title = t.title.clone();
                    x.status = t.status.clone();
                    x.assignee = t.assignee.clone();
                    x.deps = deps;
                    board.tasks.push(x);
                }
            }
        }
        Some(None) => {
            if let Some(id) = &task_id {
                board.tasks.retain(|x| &x.id != id);
                board.leases.retain(|l| l.task.as_deref() != Some(id));
            }
        }
        None => {}
    }
    if let (Some(leases), Some(id)) = (&d.leases, &task_id) {
        board.leases.retain(|l| l.task.as_deref() != Some(id));
        for l in leases {
            let mut x = LeaseInfo::default();
            x.glob = l.glob.clone();
            x.holder = l.holder.clone();
            x.task = Some(id.clone());
            board.leases.push(x);
        }
    }
    if let Some(a) = &d.agent {
        let x = match board.agents.iter_mut().position(|x| x.id == a.id) {
            Some(i) => &mut board.agents[i],
            None => {
                let mut x = AgentSummary::default();
                x.id = a.id.clone();
                board.agents.push(x);
                board.agents.last_mut().unwrap()
            }
        };
        x.name = a.name.clone();
        if a.role.is_some() {
            x.role = a.role.clone();
        }
        if a.kind.is_some() {
            x.kind = a.kind.clone();
        }
        x.status = a.status.clone();
        if a.pane_id.is_some() {
            x.pane = a.pane_id.clone();
        }
        if a.context_used.is_some() {
            x.context_used = a.context_used;
        }
        if a.last_seen.is_some() {
            x.last_seen = a.last_seen;
        }
    }
    true
}

/// One event, decoded.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Event {
    /// `workspace.*`.
    Workspace {
        action: CandiAction,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `tab.*`.
    Tab {
        action: CandiAction,
        tab: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `pane.created`, `pane.closed`, `pane.focused`.
    Pane {
        action: CandiAction,
        pane: Option<String>,
        tab: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `pane.agent_status_changed`: the agent in a pane went `working`,
    /// `idle`, ...
    AgentStatus {
        pane: Option<String>,
        tab: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        status: Option<String>,
        from: Option<String>,
    },
    /// `pane.program_status_changed`, `pane.title`, `pane.cwd`,
    /// `pane.process`, `pane.output` (0.48): something about a pane's
    /// program changed. `what` is the kind's suffix (`program_status_changed`,
    /// `title`, `cwd`, `process`, `output`); the fields are in `raw`
    /// (docs/api.md, Events). `pane.output` carries no content: read it with
    /// `pane_read` or watch it with [`Remote::pane_stream`].
    PaneChange {
        what: String,
        pane: Option<String>,
        tab: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `layout.changed` (read it with `layout_get`) and `tab.moved` (0.48).
    Layout {
        tab: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `host.*` (0.48): `host.notify`, `host.seen`, `host.confirm_pending`,
    /// `host.confirm_resolved`. `what` is the suffix.
    Host { what: String, raw: Value },
    /// `project.opened` / `project.closed` (0.53): a project in scope whose
    /// team came up in candi session `session` (`opened: true`) or went
    /// down. A move to another session is a close then an open. Up to ~2 s
    /// late, not in `events_history`; older hosts never send them.
    Project {
        opened: bool,
        project: Option<String>,
        session: Option<String>,
        workspace: Option<String>,
        raw: Value,
    },
    /// `pane.output_matched`: a pane's output matched the `output` filter.
    OutputMatched {
        pane: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// `agent.state` (0.50): an agent's state changed (`working`,
    /// `needs_input`, `idle`, `blocked`, `failed`). Patch the board with
    /// [`apply_agent_state`]; no re-fetch needed.
    AgentState {
        agent: Option<String>,
        project: Option<String>,
        seq: Option<u64>,
        state: Option<String>,
        from: Option<String>,
        /// Unix seconds the state began.
        since: Option<i64>,
        /// While `needs_input`: the question and its answer keys.
        needs_input: Option<AgentNeedsInput>,
        /// `data.delta`, as on other agent ledger events.
        delta: Option<LedgerDelta>,
        raw: Value,
    },
    /// `agent.prompt` (0.50): a queued prompt moved (`queued`, `delivered`,
    /// `cancelled`, `dropped`). Re-read `agent_prompt_list` or patch by `id`.
    AgentPrompt {
        agent: Option<String>,
        project: Option<String>,
        id: Option<u64>,
        status: Option<String>,
        /// `queued` only: its place in the queue.
        position: Option<u64>,
        raw: Value,
    },
    /// `agent.transcript` (0.50): the agent's transcript grew (or was
    /// rewritten: `reset`). Fetch from your last cursor with
    /// `agent_transcript`; the event carries no text.
    AgentTranscript {
        agent: Option<String>,
        project: Option<String>,
        harness: Option<String>,
        /// The new end cursor.
        cursor: Option<String>,
        /// The previous end cursor.
        from: Option<String>,
        reset: bool,
    },
    /// A board event from a ledger.
    Ledger(LedgerEvent),
    /// A kind this bridge does not know yet (or an event without `kind`).
    Unknown { kind: String, raw: Value },
}

/// `agent.state`, `agent.prompt` and `agent.transcript` (0.50). They
/// share the `agent.` prefix with the ledger's agent events but are not
/// board changes to re-fetch.
fn decode_agent_event(kind: &str, v: &Value) -> Option<Event> {
    let data = v.get("data").cloned().unwrap_or(Value::Null);
    let ds = |k: &str| data.get(k).and_then(Value::as_str).map(str::to_owned);
    Some(match kind {
        "agent.state" => {
            let state = ds("state");
            let needs_input = data
                .get("detail")
                .filter(|_| state.as_deref() == Some("needs_input"))
                .and_then(|d| serde_json::from_value(d.clone()).ok());
            Event::AgentState {
                agent: s(v, "agent"),
                project: s(v, "project"),
                seq: v.get("seq").and_then(Value::as_u64),
                from: ds("from"),
                since: data.get("since").and_then(Value::as_i64),
                needs_input,
                state,
                delta: data
                    .get("delta")
                    .filter(|d| d.is_object())
                    .and_then(|d| serde_json::from_value(d.clone()).ok()),
                raw: v.clone(),
            }
        }
        "agent.prompt" => Event::AgentPrompt {
            agent: s(v, "agent"),
            project: s(v, "project"),
            id: data.get("id").and_then(Value::as_u64),
            status: ds("status"),
            position: data.get("position").and_then(Value::as_u64),
            raw: v.clone(),
        },
        "agent.transcript" => Event::AgentTranscript {
            agent: s(v, "agent"),
            project: s(v, "project"),
            harness: ds("harness"),
            cursor: ds("cursor"),
            from: ds("from"),
            reset: data.get("reset").and_then(Value::as_bool).unwrap_or(false),
        },
        _ => return None,
    })
}

/// Patches `board` with an [`Event::AgentState`]: the agent's `state`,
/// `state_since` and `needs_input` (cleared outside `needs_input`), plus
/// its `data.delta`. False for any other event or an agent not on the board
/// (re-fetch `team_status` then).
pub fn apply_agent_state(board: &mut BoardStatus, ev: &Event) -> bool {
    let Event::AgentState { agent: Some(id), state, since, needs_input, .. } = ev else {
        return false;
    };
    let Some(a) = board.agents.iter_mut().find(|a| &a.id == id || &a.name == id) else {
        return false;
    };
    a.state = state.clone();
    if since.is_some() {
        a.state_since = *since;
    }
    a.needs_input = needs_input.clone();
    true
}

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_owned)
}

impl Event {
    /// Decodes one event object of an `events_wait` page. Never fails: an
    /// unknown kind is [`Event::Unknown`].
    pub fn decode(v: Value) -> Event {
        let kind = s(&v, "kind").unwrap_or_default();
        let (prefix, rest) = kind.split_once('.').unwrap_or((kind.as_str(), ""));
        if let Some(e) = decode_agent_event(&kind, &v) {
            return e;
        }
        let family = match prefix {
            "task" => Some(LedgerFamily::Task),
            "review" => Some(LedgerFamily::Review),
            "agent" => Some(LedgerFamily::Agent),
            "lease" => Some(LedgerFamily::Lease),
            "operator" => Some(LedgerFamily::Operator),
            _ => None,
        };
        if let Some(family) = family {
            if !rest.is_empty() {
                let delta = v
                    .pointer("/data/delta")
                    .filter(|d| d.is_object())
                    .and_then(|d| serde_json::from_value(d.clone()).ok());
                return Event::Ledger(LedgerEvent {
                    family,
                    action: rest.to_owned(),
                    kind: kind.clone(),
                    project: s(&v, "project"),
                    seq: v.get("seq").and_then(Value::as_u64),
                    at: s(&v, "at"),
                    task: s(&v, "task"),
                    agent: s(&v, "agent"),
                    data: v.get("data").cloned(),
                    delta,
                });
            }
        }
        match (prefix, rest) {
            ("workspace", a) if !a.is_empty() => Event::Workspace {
                action: CandiAction::parse(a),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                raw: v,
            },
            ("layout", "changed") | ("tab", "moved") => Event::Layout {
                tab: s(&v, "tab"),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                raw: v,
            },
            ("project", a @ ("opened" | "closed")) => Event::Project {
                opened: a == "opened",
                project: s(&v, "project"),
                session: s(&v, "session"),
                workspace: s(&v, "workspace"),
                raw: v,
            },
            ("host", a) if !a.is_empty() => Event::Host {
                what: a.to_owned(),
                raw: v,
            },
            ("pane", a @ ("program_status_changed" | "title" | "cwd" | "process" | "output")) => {
                Event::PaneChange {
                    what: a.to_owned(),
                    pane: s(&v, "pane"),
                    tab: s(&v, "tab"),
                    workspace: s(&v, "workspace"),
                    project: s(&v, "project"),
                    raw: v,
                }
            }
            ("tab", a) if !a.is_empty() => Event::Tab {
                action: CandiAction::parse(a),
                tab: s(&v, "tab"),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                raw: v,
            },
            ("pane", "agent_status_changed") => Event::AgentStatus {
                pane: s(&v, "pane"),
                tab: s(&v, "tab"),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                status: s(&v, "agent_status"),
                from: s(&v, "from"),
            },
            ("pane", "output_matched") => Event::OutputMatched {
                pane: s(&v, "pane"),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                raw: v,
            },
            ("pane", a) if !a.is_empty() => Event::Pane {
                action: CandiAction::parse(a),
                pane: s(&v, "pane"),
                tab: s(&v, "tab"),
                workspace: s(&v, "workspace"),
                project: s(&v, "project"),
                raw: v,
            },
            _ => Event::Unknown { kind, raw: v },
        }
    }

    /// The project root the event belongs to, when it says.
    pub fn project(&self) -> Option<&str> {
        match self {
            Event::Workspace { project, .. }
            | Event::Tab { project, .. }
            | Event::Pane { project, .. }
            | Event::AgentStatus { project, .. }
            | Event::OutputMatched { project, .. }
            | Event::PaneChange { project, .. }
            | Event::Layout { project, .. } => project.as_deref(),
            Event::Project { project, .. } => project.as_deref(),
            Event::AgentState { project, .. }
            | Event::AgentPrompt { project, .. }
            | Event::AgentTranscript { project, .. } => project.as_deref(),
            Event::Ledger(l) => l.project.as_deref(),
            Event::Host { raw, .. } | Event::Unknown { raw, .. } => {
                raw.get("project").and_then(Value::as_str)
            }
        }
    }

    /// True when a board view (tasks, agents, reviews, leases) is stale after it.
    pub fn touches_board(&self) -> bool {
        matches!(self, Event::Ledger(_) | Event::AgentState { .. })
    }

    /// True when the board must be re-fetched: a ledger event without a
    /// `data.delta` (hosts before 0.48). With a delta, [`apply_delta`]
    /// patches the board in place.
    pub fn needs_board_refetch(&self) -> bool {
        match self {
            Event::Ledger(l) => l.delta.is_none() && l.family != LedgerFamily::Operator,
            _ => false,
        }
    }

    /// True when a candi view (workspaces, tabs, panes) is stale after it.
    pub fn touches_layout(&self) -> bool {
        matches!(
            self,
            Event::Workspace { .. } | Event::Tab { .. } | Event::Pane { .. } | Event::Layout { .. }
        )
    }
}

/// What to watch ([`Remote::subscribe`]).
#[derive(Debug, Clone, Default)]
pub struct EventFilter {
    /// Only these kinds or kind prefixes, e.g. `["task", "pane.agent_status_changed"]`.
    pub kinds: Vec<String>,
    /// Only events of these projects (names or roots; 0.48 hosts). Empty:
    /// the `Remote`'s project, or every project in scope.
    pub projects: Vec<String>,
    /// Only events of this pane: bare, or qualified `<session>/<pane>`
    /// (0.51: then that session's candi events).
    pub pane: Option<String>,
    /// 0.51: watch this candi session's events instead of the operator's
    /// own (its events carry `session` and qualified pane ids). A 0.50 host
    /// ignores it.
    pub session: Option<String>,
    /// With `pane`: wait until its output matches this regular expression.
    pub output: Option<String>,
    /// Seconds each long-poll waits on the host (default 30, at most 60).
    pub timeout: Option<u64>,
}

/// One `events_wait` answer, decoded.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EventBatch {
    /// Pass to the next poll (also kept by the [`Subscription`]).
    pub cursor: String,
    /// The host did not know the cursor and started over: events were
    /// missed, re-fetch the snapshot.
    pub reset: bool,
    /// The events, oldest first.
    pub events: Vec<Event>,
}

impl EventBatch {
    /// Decodes an `events_wait` result (`{cursor, events, reset?}`).
    pub fn decode(page: jonggrang_sdk::EventsPage) -> EventBatch {
        EventBatch {
            cursor: page.cursor,
            reset: page.reset,
            events: page.events.into_iter().map(Event::decode).collect(),
        }
    }
}

impl Remote {
    /// One `events_wait` long-poll from `cursor` (`None`: from now).
    pub async fn poll_events(&self, filter: &EventFilter, cursor: Option<&str>) -> Result<EventBatch> {
        let mut a = EventsWaitArgs::new();
        if let Some(c) = cursor {
            a = a.cursor(c);
        }
        if !filter.kinds.is_empty() {
            a = a.kinds(filter.kinds.iter().cloned());
        }
        if let Some(p) = &filter.pane {
            a = a.pane(p.clone());
        }
        if let Some(s) = &filter.session {
            a = a.session(s.clone());
        }
        if let Some(o) = &filter.output {
            a = a.output(o.clone());
        }
        if let Some(t) = filter.timeout {
            a = a.timeout(t);
        }
        if !filter.projects.is_empty() {
            a.projects = Some(filter.projects.clone());
        }
        Ok(EventBatch::decode(self.run(a).await?))
    }

    fn sdk_filter(&self, f: &EventFilter) -> jonggrang_sdk::EventFilter {
        jonggrang_sdk::EventFilter {
            project: if f.projects.is_empty() {
                self.project().map(str::to_owned)
            } else {
                None
            },
            projects: f.projects.clone(),
            kinds: f.kinds.clone(),
            pane: f.pane.clone(),
            session: f.session.clone(),
            output: f.output.clone(),
            timeout: f.timeout,
        }
    }

    /// Every event from `cursor` on (`None`: from now), as batches, in a
    /// background task until the [`Subscription`] is dropped. A `reset`
    /// batch means events were missed: re-fetch the snapshot. Subscribe
    /// before taking the snapshot so nothing falls between them.
    ///
    /// A 0.48 host pushes events (`events/subscribe`): each batch then holds
    /// one event. Older hosts, and filters with `output`, are long-polled
    /// with `events_wait`.
    ///
    /// An error ends the subscription (it is the last item). After a
    /// reconnect, subscribe again on the new `Remote` from
    /// [`Subscription::cursor`] to continue where this one stopped.
    pub fn subscribe(&self, filter: EventFilter, cursor: Option<String>) -> Subscription {
        let (tx, rx) = mpsc::channel(64);
        let last = Arc::new(Mutex::new(cursor));
        let remote = self.clone();
        let keep = last.clone();
        let feed = self
            .transport()
            .event_feed(self.sdk_filter(&filter), last.lock().unwrap().clone());
        if let Some(mut feed) = feed {
            let task = tokio::spawn(async move {
                while let Some(item) = feed.next().await {
                    let item = item.map(|v| {
                        let cursor = feed.cursor().unwrap_or_default();
                        if v.get("kind").and_then(Value::as_str) == Some("reset") {
                            let cursor = v
                                .get("cursor")
                                .and_then(Value::as_str)
                                .map(str::to_owned)
                                .unwrap_or(cursor);
                            EventBatch { cursor, reset: true, events: Vec::new() }
                        } else {
                            EventBatch { cursor, reset: false, events: vec![Event::decode(v)] }
                        }
                    });
                    match item {
                        Ok(b) => {
                            *keep.lock().unwrap() = Some(b.cursor.clone());
                            if tx.send(Ok(b)).await.is_err() {
                                return;
                            }
                        }
                        Err(e) => {
                            let e = remote.report_err(e);
                            let _ = tx.send(Err(e)).await;
                            return;
                        }
                    }
                }
                let e = remote.report_err(Error::Closed("event feed ended".into()));
                let _ = tx.send(Err(e)).await;
            });
            return Subscription { rx, task, last };
        }
        let task = tokio::spawn(async move {
            loop {
                let from = keep.lock().unwrap().clone();
                match remote.poll_events(&filter, from.as_deref()).await {
                    Ok(batch) => {
                        *keep.lock().unwrap() = Some(batch.cursor.clone());
                        // An empty page is a long-poll timeout: nothing to tell.
                        if batch.events.is_empty() && !batch.reset {
                            continue;
                        }
                        if tx.send(Ok(batch)).await.is_err() {
                            return;
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e)).await;
                        return;
                    }
                }
            }
        });
        Subscription { rx, task, last }
    }
}

/// The batches of [`Remote::subscribe`].
#[derive(Debug)]
pub struct Subscription {
    rx: mpsc::Receiver<Result<EventBatch, Error>>,
    task: tokio::task::JoinHandle<()>,
    last: Arc<Mutex<Option<String>>>,
}

impl Subscription {
    /// The next batch; `None` after an error was returned.
    pub async fn next(&mut self) -> Option<Result<EventBatch>> {
        self.rx.recv().await
    }

    /// The cursor after the last batch the host answered (to resume on a
    /// new connection).
    pub fn cursor(&self) -> Option<String> {
        self.last.lock().unwrap().clone()
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        self.task.abort();
    }
}
