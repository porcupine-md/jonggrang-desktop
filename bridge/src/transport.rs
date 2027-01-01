//! The seam between the bridge and the wire: [`Transport`] is what a
//! [`crate::Remote`] calls. [`SdkTransport`] is the real one (an SDK
//! operator stream over iroh or lite); [`MockTransport`] answers from canned
//! responses, for tests here and in the app.

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use jonggrang_sdk::{
    Error, EventFilter as SdkEventFilter, EventStream, Grant, Operator, PaneEvent, PaneOptions,
    Result, Session, Value,
};
use tokio::sync::mpsc;

/// A boxed, sendable future (the trait stays object safe).
pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// How the host is reached.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TransportKind {
    /// QUIC over iroh (hole punching, relays).
    Iroh,
    /// Plain TCP or WebSocket with a Noise handshake (LAN, VPN).
    Lite,
    /// `jonggrang mcp --operator` over SSH (stdio).
    Ssh,
    /// `jonggrang mcp --operator` on this computer (stdio).
    Local,
    /// A test double.
    Mock,
}

impl TransportKind {
    /// `iroh`, `lite`, `ssh`, `local` or `mock`.
    pub fn as_str(self) -> &'static str {
        match self {
            TransportKind::Iroh => "iroh",
            TransportKind::Lite => "lite",
            TransportKind::Ssh => "ssh",
            TransportKind::Local => "local",
            TransportKind::Mock => "mock",
        }
    }
}

/// One operator connection: call a tool by name and get its result text.
pub trait Transport: Send + Sync + 'static {
    /// Calls `tool` with `args`; the tool's result text, or the error
    /// (a refusal is [`Error::Tool`]).
    fn call_text<'a>(&'a self, tool: &'a str, args: Value) -> BoxFut<'a, Result<String>>;
    /// The tool names this connection lists (they depend on the mode).
    fn tool_names(&self) -> BoxFut<'_, Result<Vec<String>>>;
    /// The tools this connection lists, as `tools/list` has them (`name`,
    /// `inputSchema`, ...): what a host accepts beyond its tool names, e.g.
    /// 0.51's `pane_list {all_sessions}`. Default: `{name}` each.
    fn tools(&self) -> BoxFut<'_, Result<Vec<Value>>> {
        Box::pin(async move {
            Ok(self
                .tool_names()
                .await?
                .into_iter()
                .map(|n| serde_json::json!({ "name": n }))
                .collect())
        })
    }
    /// A liveness check.
    fn ping(&self) -> BoxFut<'_, Result<()>>;
    /// Closes the connection.
    fn close(&self) -> BoxFut<'_, ()>;
    /// How the host is reached.
    fn kind(&self) -> TransportKind;
    /// What the host granted at `initialize` (mode, scope); `None` from a
    /// host before 0.48, which does not say.
    fn grant(&self) -> Option<Grant> {
        None
    }
    /// A server-push event feed (`events/subscribe`), when the host offers
    /// one; `None`: the caller long-polls `events_wait` instead.
    fn event_feed(&self, _filter: SdkEventFilter, _cursor: Option<String>) -> Option<EventFeed> {
        None
    }
    /// Whether [`Transport::event_feed`] gives a push feed (for filters
    /// without `output`).
    fn pushes_events(&self) -> bool {
        false
    }
    /// Watches one pane live (`jonggrang/pane/1`): a snapshot, then output,
    /// resizes and exit. Hosts before 0.48 refuse the stream kind
    /// ([`Error::VersionMismatch`]): poll `pane_read` then.
    fn pane_stream(&self, opts: PaneOptions) -> BoxFut<'_, Result<PaneWatch>> {
        let _ = opts;
        Box::pin(async {
            Err(Error::VersionMismatch(
                "this transport has no pane stream".into(),
            ))
        })
    }
}

/// Events from a push subscription, one at a time; a missed-events reset
/// comes as `{"kind": "reset", "cursor": …}` (as the SDK's `events` yields it).
#[derive(Debug)]
pub enum EventFeed {
    /// The SDK's stream.
    Sdk(EventStream),
    /// A channel (tests).
    Chan {
        rx: mpsc::UnboundedReceiver<Result<Value>>,
        cursor: Arc<Mutex<Option<String>>>,
    },
    /// The stdio transport's push subscription: each event with the cursor
    /// after it; dropping it unsubscribes.
    Push {
        rx: mpsc::UnboundedReceiver<crate::stdio::PushItem>,
        cursor: Arc<Mutex<Option<String>>>,
        _guard: FeedGuard,
    },
}

/// Runs a closure once when dropped (an unsubscribe).
pub struct FeedGuard(Option<Box<dyn FnOnce() + Send + Sync>>);

impl FeedGuard {
    /// Runs `f` on drop.
    pub fn new(f: impl FnOnce() + Send + Sync + 'static) -> Self {
        FeedGuard(Some(Box::new(f)))
    }
}

impl std::fmt::Debug for FeedGuard {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("FeedGuard")
    }
}

impl Drop for FeedGuard {
    fn drop(&mut self) {
        if let Some(f) = self.0.take() {
            f();
        }
    }
}

impl EventFeed {
    /// The next event; `None` when the feed ended.
    pub async fn next(&mut self) -> Option<Result<Value>> {
        match self {
            EventFeed::Sdk(s) => s.next().await,
            EventFeed::Chan { rx, cursor } => {
                let v = rx.recv().await?;
                if let Ok(c) = v.as_ref().map(|v| v.get("cursor").and_then(Value::as_str)) {
                    if let Some(c) = c {
                        *cursor.lock().unwrap() = Some(c.to_owned());
                    }
                }
                Some(v)
            }
            EventFeed::Push { rx, cursor, .. } => {
                let (v, c) = rx.recv().await?;
                if let Some(c) = c {
                    *cursor.lock().unwrap() = Some(c);
                }
                Some(v)
            }
        }
    }

    /// The cursor to resume after the last event.
    pub fn cursor(&self) -> Option<String> {
        match self {
            EventFeed::Sdk(s) => s.cursor(),
            EventFeed::Chan { cursor, .. } | EventFeed::Push { cursor, .. } => {
                cursor.lock().unwrap().clone()
            }
        }
    }
}

/// One pane watched live ([`crate::Remote::pane_stream`]). Dropping it
/// stops watching. Watching never resizes the pane.
#[derive(Debug)]
pub struct PaneWatch {
    rx: mpsc::Receiver<Result<PaneEvent>>,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl PaneWatch {
    /// A watch fed from a channel (tests, or another source).
    pub fn from_channel(rx: mpsc::Receiver<Result<PaneEvent>>) -> Self {
        PaneWatch { rx, task: None }
    }

    /// A watch fed by `task`, which is aborted when the watch is dropped.
    pub(crate) fn with_task(
        rx: mpsc::Receiver<Result<PaneEvent>>,
        task: tokio::task::JoinHandle<()>,
    ) -> Self {
        PaneWatch { rx, task: Some(task) }
    }

    /// The next event: [`PaneEvent::Snapshot`] first, then `Data` (raw
    /// VT bytes), `Resize`, and `Exit` or `Lagged` last (`Lagged`: open a
    /// new watch for a fresh snapshot). `None` when it ended.
    pub async fn next(&mut self) -> Option<Result<PaneEvent>> {
        self.rx.recv().await
    }
}

impl Drop for PaneWatch {
    fn drop(&mut self) {
        if let Some(t) = &self.task {
            t.abort();
        }
    }
}

/// The tools that block on the host until something happens (long-polls).
/// They go to a stream of their own: see [`SdkTransport`].
pub const LONG_POLL_TOOLS: &[&str] = &["events_wait"];

/// Whether `tool` is sent on the long-poll stream rather than the main one.
pub fn is_long_poll(tool: &str) -> bool {
    LONG_POLL_TOOLS.contains(&tool)
}

/// The real transport: one SDK [`Session`] and its operator stream.
///
/// Events come by server push (`events/subscribe`, 0.48 hosts) on the main
/// stream. A host before 0.48 has no push and answers one stream's requests
/// one at a time, so an `events_wait` long-poll (up to 30 s) would hold up
/// every other call: long-polls ([`LONG_POLL_TOOLS`]) go to a second
/// stream, opened only on first use (never with a pushing host unless
/// `events_wait` is called directly). Event cursors live in the operator
/// server's memory, so every long-poll stays on that one second stream.
pub struct SdkTransport {
    session: Session,
    op: Operator,
    events: tokio::sync::OnceCell<Operator>,
}

impl SdkTransport {
    /// Opens the operator stream of `session` (this is where a dial fails).
    pub async fn open(session: Session) -> Result<Self> {
        let op = session.operator().await?;
        Ok(SdkTransport {
            session,
            op,
            events: tokio::sync::OnceCell::new(),
        })
    }

    /// The SDK session, e.g. for [`Session::terminal`].
    pub fn session(&self) -> &Session {
        &self.session
    }

    /// The SDK operator handle (the escape hatch: every SDK method).
    pub fn operator(&self) -> &Operator {
        &self.op
    }
}

impl Transport for SdkTransport {
    fn call_text<'a>(&'a self, tool: &'a str, args: Value) -> BoxFut<'a, Result<String>> {
        if !is_long_poll(tool) {
            return Box::pin(self.op.call_text(tool, args));
        }
        Box::pin(async move {
            let op = self.events.get_or_try_init(|| self.session.operator()).await?;
            op.call_text(tool, args).await
        })
    }

    fn tool_names(&self) -> BoxFut<'_, Result<Vec<String>>> {
        Box::pin(async move {
            let tools = self.op.tools().await?;
            Ok(tools
                .iter()
                .filter_map(|t| t.get("name").and_then(Value::as_str).map(str::to_owned))
                .collect())
        })
    }

    fn tools(&self) -> BoxFut<'_, Result<Vec<Value>>> {
        Box::pin(self.op.tools())
    }

    fn ping(&self) -> BoxFut<'_, Result<()>> {
        Box::pin(self.op.ping())
    }

    fn close(&self) -> BoxFut<'_, ()> {
        Box::pin(async move {
            if let Some(ev) = self.events.get() {
                ev.close().await;
            }
            self.op.close().await;
            self.session.close().await;
        })
    }

    fn kind(&self) -> TransportKind {
        match self.session.transport() {
            "lite" => TransportKind::Lite,
            _ => TransportKind::Iroh,
        }
    }

    fn grant(&self) -> Option<Grant> {
        self.op.grant().cloned()
    }

    fn pushes_events(&self) -> bool {
        self.op.pushes_events()
    }

    fn event_feed(&self, filter: SdkEventFilter, cursor: Option<String>) -> Option<EventFeed> {
        // Push subscriptions ride the main stream; `output` filters are long-poll only.
        if !self.op.pushes_events() || filter.output.is_some() {
            return None;
        }
        Some(EventFeed::Sdk(match cursor {
            Some(c) => self.op.events_from(filter, c),
            None => self.op.events(filter),
        }))
    }

    fn pane_stream(&self, opts: PaneOptions) -> BoxFut<'_, Result<PaneWatch>> {
        Box::pin(async move {
            let mut s = self.session.pane_stream_with(opts).await?;
            let (tx, rx) = mpsc::channel(256);
            let task = tokio::spawn(async move {
                while let Some(ev) = s.next().await {
                    if tx.send(ev).await.is_err() {
                        return;
                    }
                }
            });
            Ok(PaneWatch {
                rx,
                task: Some(task),
            })
        })
    }
}

/// One canned answer of a [`MockTransport`].
pub type MockReply = std::result::Result<String, Error>;

/// A transport that answers from canned responses, per tool, in order (the
/// last one repeats). Records every call. For tests: no network.
#[derive(Clone, Default)]
pub struct MockTransport {
    inner: Arc<Mutex<MockInner>>,
}

#[derive(Default)]
struct MockInner {
    replies: HashMap<String, VecDeque<MockReplyFn>>,
    calls: Vec<(String, Value)>,
    tools: Vec<String>,
    defs: Option<Vec<Value>>,
    ping: Option<String>,
    closed: bool,
    grant: Option<Grant>,
    push: Option<Vec<mpsc::UnboundedSender<Result<Value>>>>,
    feeds: Vec<(SdkEventFilter, Option<String>)>,
    panes: HashMap<String, Vec<Result<PaneEvent>>>,
}

type MockReplyFn = Arc<dyn Fn(&Value) -> MockReply + Send + Sync>;

impl MockTransport {
    /// An empty mock: every tool fails with [`Error::Tool`] until given a reply.
    pub fn new() -> Self {
        Self::default()
    }

    /// Queues `text` as the next answer of `tool`.
    pub fn reply(&self, tool: &str, text: impl Into<String>) -> &Self {
        let text = text.into();
        self.reply_with(tool, move |_| Ok(text.clone()))
    }

    /// Queues `value` (as JSON text) as the next answer of `tool`.
    pub fn reply_json(&self, tool: &str, value: Value) -> &Self {
        self.reply(tool, value.to_string())
    }

    /// Queues an error as the next answer of `tool` (made by `f` each time it repeats).
    pub fn fail(&self, tool: &str, f: impl Fn() -> Error + Send + Sync + 'static) -> &Self {
        self.reply_with(tool, move |_| Err(f()))
    }

    /// Queues an answer computed from the call's arguments.
    pub fn reply_with(
        &self,
        tool: &str,
        f: impl Fn(&Value) -> MockReply + Send + Sync + 'static,
    ) -> &Self {
        self.inner
            .lock()
            .unwrap()
            .replies
            .entry(tool.to_owned())
            .or_default()
            .push_back(Arc::new(f));
        self
    }

    /// The tool names [`Transport::tool_names`] returns.
    pub fn set_tools(&self, names: &[&str]) -> &Self {
        self.inner.lock().unwrap().tools = names.iter().map(|s| s.to_string()).collect();
        self
    }

    /// What [`Transport::tools`] returns (and [`Transport::tool_names`] their
    /// names): tool definitions with an `inputSchema`, e.g. a 0.51 host's
    /// `pane_list` with `all_sessions`. Unset: `{name}` of each
    /// [`MockTransport::set_tools`] name.
    pub fn set_tool_defs(&self, defs: Vec<Value>) -> &Self {
        let mut g = self.inner.lock().unwrap();
        g.tools = defs
            .iter()
            .filter_map(|t| t.get("name").and_then(Value::as_str).map(str::to_owned))
            .collect();
        g.defs = Some(defs);
        self
    }

    /// Makes [`Transport::ping`] fail with [`Error::Closed`] (`None`: succeed).
    pub fn set_ping_failure(&self, reason: Option<&str>) -> &Self {
        self.inner.lock().unwrap().ping = reason.map(str::to_owned);
        self
    }

    /// Every call so far: tool and arguments.
    pub fn calls(&self) -> Vec<(String, Value)> {
        self.inner.lock().unwrap().calls.clone()
    }

    /// The calls of one tool, arguments only.
    pub fn calls_of(&self, tool: &str) -> Vec<Value> {
        self.calls()
            .into_iter()
            .filter(|(t, _)| t == tool)
            .map(|(_, a)| a)
            .collect()
    }

    /// The grant [`Transport::grant`] returns (a 0.48 host).
    pub fn set_grant(&self, grant: Option<Grant>) -> &Self {
        self.inner.lock().unwrap().grant = grant;
        self
    }

    /// Offers server-push events: [`Transport::event_feed`] then returns a
    /// feed that [`MockTransport::push_event`] writes to.
    pub fn set_push(&self, on: bool) -> &Self {
        self.inner.lock().unwrap().push = on.then(Vec::new);
        self
    }

    /// Sends one event (or a `{"kind":"reset"}`) to every open push feed.
    pub fn push_event(&self, ev: Result<Value>) -> &Self {
        if let Some(sinks) = &mut self.inner.lock().unwrap().push {
            sinks.retain(|s| s.send(ev.clone()).is_ok());
        }
        self
    }

    /// The filters and cursors push feeds were opened with.
    pub fn feeds(&self) -> Vec<(SdkEventFilter, Option<String>)> {
        self.inner.lock().unwrap().feeds.clone()
    }

    /// What [`Transport::pane_stream`] plays for `pane` (then it ends).
    pub fn pane_events(&self, pane: &str, events: Vec<Result<PaneEvent>>) -> &Self {
        self.inner
            .lock()
            .unwrap()
            .panes
            .insert(pane.to_owned(), events);
        self
    }

    /// Whether [`Transport::close`] ran.
    pub fn closed(&self) -> bool {
        self.inner.lock().unwrap().closed
    }
}

impl Transport for MockTransport {
    fn call_text<'a>(&'a self, tool: &'a str, args: Value) -> BoxFut<'a, Result<String>> {
        let reply = {
            let mut g = self.inner.lock().unwrap();
            g.calls.push((tool.to_owned(), args.clone()));
            g.replies.get_mut(tool).and_then(|q| {
                if q.len() > 1 {
                    q.pop_front()
                } else {
                    q.front().cloned()
                }
            })
        };
        Box::pin(async move {
            match reply {
                Some(f) => f(&args),
                None => Err(Error::Tool {
                    tool: tool.to_owned(),
                    message: "no mock reply".into(),
                    code: None,
                    detail: None,
                }),
            }
        })
    }

    fn tool_names(&self) -> BoxFut<'_, Result<Vec<String>>> {
        let tools = self.inner.lock().unwrap().tools.clone();
        Box::pin(async move { Ok(tools) })
    }

    fn tools(&self) -> BoxFut<'_, Result<Vec<Value>>> {
        let g = self.inner.lock().unwrap();
        let defs = g.defs.clone().unwrap_or_else(|| {
            g.tools.iter().map(|n| serde_json::json!({ "name": n })).collect()
        });
        Box::pin(async move { Ok(defs) })
    }

    fn ping(&self) -> BoxFut<'_, Result<()>> {
        let fail = self.inner.lock().unwrap().ping.clone();
        Box::pin(async move {
            match fail {
                Some(r) => Err(Error::Closed(r)),
                None => Ok(()),
            }
        })
    }

    fn close(&self) -> BoxFut<'_, ()> {
        self.inner.lock().unwrap().closed = true;
        Box::pin(async {})
    }

    fn kind(&self) -> TransportKind {
        TransportKind::Mock
    }

    fn grant(&self) -> Option<Grant> {
        self.inner.lock().unwrap().grant.clone()
    }

    fn pushes_events(&self) -> bool {
        self.inner.lock().unwrap().push.is_some()
    }

    fn event_feed(&self, filter: SdkEventFilter, cursor: Option<String>) -> Option<EventFeed> {
        let mut g = self.inner.lock().unwrap();
        let sinks = g.push.as_mut()?;
        let (tx, rx) = mpsc::unbounded_channel();
        sinks.push(tx);
        g.feeds.push((filter, cursor.clone()));
        Some(EventFeed::Chan {
            rx,
            cursor: Arc::new(Mutex::new(cursor)),
        })
    }

    fn pane_stream(&self, opts: PaneOptions) -> BoxFut<'_, Result<PaneWatch>> {
        let evs = self.inner.lock().unwrap().panes.get(&opts.pane).cloned();
        Box::pin(async move {
            let evs = evs.ok_or_else(|| Error::Refused(format!("no pane {}", opts.pane)))?;
            let (tx, rx) = mpsc::channel(evs.len().max(1));
            for e in evs {
                let _ = tx.try_send(e);
            }
            Ok(PaneWatch::from_channel(rx))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_events_wait_goes_to_the_long_poll_stream() {
        assert!(is_long_poll("events_wait"));
        for t in ["projects_list", "team_status", "pane_read", "pane_send", "agent_prompt"] {
            assert!(!is_long_poll(t), "{t}");
        }
    }
}
