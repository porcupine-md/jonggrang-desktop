//! The seam between the bridge and the wire: [`Transport`] is what a
//! [`crate::Remote`] calls. [`SdkTransport`] is the real one (an SDK
//! operator stream over iroh or lite); [`MockTransport`] answers from canned
//! responses, for tests here and in the app.

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use jonggrang_sdk::{Error, Operator, Result, Session, Value};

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
    /// A test double.
    Mock,
}

impl TransportKind {
    /// `iroh`, `lite` or `mock`.
    pub fn as_str(self) -> &'static str {
        match self {
            TransportKind::Iroh => "iroh",
            TransportKind::Lite => "lite",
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
    /// A liveness check.
    fn ping(&self) -> BoxFut<'_, Result<()>>;
    /// Closes the connection.
    fn close(&self) -> BoxFut<'_, ()>;
    /// How the host is reached.
    fn kind(&self) -> TransportKind;
}

/// The tools that block on the host until something happens (long-polls).
/// They go to a stream of their own: see [`SdkTransport`].
pub const LONG_POLL_TOOLS: &[&str] = &["events_wait"];

/// Whether `tool` is sent on the long-poll stream rather than the main one.
pub fn is_long_poll(tool: &str) -> bool {
    LONG_POLL_TOOLS.contains(&tool)
}

/// The real transport: one SDK [`Session`] and two operator streams.
///
/// The host's operator server answers one stream's requests one at a time,
/// so an `events_wait` long-poll (up to 30 s) would hold up every snapshot,
/// `pane_read` and action behind it. Long-polls ([`LONG_POLL_TOOLS`]) go to
/// a second stream, opened on first use; everything else uses the first.
/// Event cursors live in the operator server's memory, so every long-poll
/// stays on that one second stream.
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
    ping: Option<String>,
    closed: bool,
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
                }),
            }
        })
    }

    fn tool_names(&self) -> BoxFut<'_, Result<Vec<String>>> {
        let tools = self.inner.lock().unwrap().tools.clone();
        Box::pin(async move { Ok(tools) })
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
