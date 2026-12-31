//! Events as typed enums, and a subscription that follows `events_wait`'s
//! cursor and reports a reset (the UI should then re-fetch its snapshot).

use std::sync::{Arc, Mutex};

use jonggrang_sdk::api::EventsWaitArgs;
use jonggrang_sdk::{Error, Result, Value};
use serde::Serialize;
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
    /// `pane.output_matched`: a pane's output matched the `output` filter.
    OutputMatched {
        pane: Option<String>,
        workspace: Option<String>,
        project: Option<String>,
        raw: Value,
    },
    /// A board event from a ledger.
    Ledger(LedgerEvent),
    /// A kind this bridge does not know yet (or an event without `kind`).
    Unknown { kind: String, raw: Value },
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
            | Event::OutputMatched { project, .. } => project.as_deref(),
            Event::Ledger(l) => l.project.as_deref(),
            Event::Unknown { raw, .. } => raw.get("project").and_then(Value::as_str),
        }
    }

    /// True when a board view (tasks, agents, reviews, leases) is stale after it.
    pub fn touches_board(&self) -> bool {
        matches!(self, Event::Ledger(_))
    }

    /// True when a candi view (workspaces, tabs, panes) is stale after it.
    pub fn touches_layout(&self) -> bool {
        matches!(
            self,
            Event::Workspace { .. } | Event::Tab { .. } | Event::Pane { .. }
        )
    }
}

/// What to watch ([`Remote::subscribe`]).
#[derive(Debug, Clone, Default)]
pub struct EventFilter {
    /// Only these kinds or kind prefixes, e.g. `["task", "pane.agent_status_changed"]`.
    pub kinds: Vec<String>,
    /// Only events of this pane.
    pub pane: Option<String>,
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
        if let Some(o) = &filter.output {
            a = a.output(o.clone());
        }
        if let Some(t) = filter.timeout {
            a = a.timeout(t);
        }
        Ok(EventBatch::decode(self.run(a).await?))
    }

    /// Every event from `cursor` on (`None`: from now), as batches, in a
    /// background task until the [`Subscription`] is dropped. A `reset`
    /// batch means events were missed: re-fetch the snapshot. Subscribe
    /// before taking the snapshot so nothing falls between them.
    ///
    /// An error ends the subscription (it is the last item). After a
    /// reconnect, subscribe again on the new `Remote` from
    /// [`Subscription::cursor`] to continue where this one stopped.
    pub fn subscribe(&self, filter: EventFilter, cursor: Option<String>) -> Subscription {
        let (tx, rx) = mpsc::channel(64);
        let last = Arc::new(Mutex::new(cursor));
        let remote = self.clone();
        let keep = last.clone();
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
