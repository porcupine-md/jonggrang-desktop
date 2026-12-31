//! The reconnecting connection: a pure state machine ([`Fsm`]) and the task
//! that drives it ([`Connection`]), publishing [`ConnState`] and the current
//! [`Remote`] on watch channels for the UI.

use std::sync::Arc;
use std::time::Duration;

use jonggrang_sdk::{Client, Error, LiteAddr, Machine, Mode, Result};
use serde::Serialize;
use tokio::sync::{mpsc, watch};

use crate::remote::Remote;
use crate::transport::{BoxFut, SdkTransport, Transport, TransportKind};

/// True for errors that mean the connection itself is gone or refused
/// (rather than one tool call failing).
pub fn is_connection_error(e: &Error) -> bool {
    matches!(
        e,
        Error::NotPaired(_)
            | Error::Revoked(_)
            | Error::ModeChanged(_)
            | Error::HostStopped(_)
            | Error::VersionMismatch(_)
            | Error::Unreachable(_)
            | Error::Closed(_)
    )
}

fn rank(m: Mode) -> u8 {
    match m {
        Mode::ReadOnly => 0,
        Mode::Control => 1,
        Mode::Full => 2,
    }
}

/// The mode a connection effectively has: what the machine was granted,
/// lowered to read-only when the host lists no write tool (the host may
/// have changed the mode since pairing; `initialize` does not say).
pub fn effective_mode(granted: Mode, tools: &[String]) -> Mode {
    let writes = tools.iter().any(|t| {
        jonggrang_sdk::api::ToolInfo::get(t)
            .map(|i| !i.read_only())
            .unwrap_or(false)
    });
    match (writes, granted) {
        (false, _) => Mode::ReadOnly,
        (true, Mode::ReadOnly) => Mode::Control,
        (true, m) => m,
    }
}

/// What the UI shows about a connection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ConnState {
    /// Not started.
    Idle,
    /// Dialling; `attempt` counts from 1 since the last success.
    Connecting { attempt: u32 },
    /// Connected.
    Online { transport: TransportKind, mode: Mode },
    /// The last dial failed or the connection dropped; retrying in `retry_in_ms`.
    Offline {
        attempt: u32,
        retry_in_ms: u64,
        reason: String,
    },
    /// The host revoked this device: pair again. No retry.
    Revoked { reason: String },
    /// The host does not know this device (or the pairing expired): pair again.
    NotPaired { reason: String },
    /// The device's mode is below what this connection needs.
    ModeTooLow {
        reason: String,
        required: Option<Mode>,
        granted: Option<Mode>,
    },
    /// The host speaks another protocol version: update one side.
    Incompatible { reason: String },
    /// Stopped on request.
    Stopped,
}

impl ConnState {
    /// Online.
    pub fn is_online(&self) -> bool {
        matches!(self, ConnState::Online { .. })
    }

    /// A state that does not retry on its own (needs the user).
    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            ConnState::Revoked { .. }
                | ConnState::NotPaired { .. }
                | ConnState::ModeTooLow { .. }
                | ConnState::Incompatible { .. }
                | ConnState::Stopped
        )
    }
}

/// What the state machine is told.
#[derive(Debug)]
pub enum Input {
    /// Start, or reconnect on the user's request (resets the attempts).
    Start,
    /// The dial succeeded.
    Connected { transport: TransportKind, mode: Mode },
    /// The dial failed.
    Failed(Error),
    /// The connection dropped (a call or a ping saw a connection error).
    Lost(Error),
    /// The retry delay is over.
    RetryNow,
    /// Stop for good.
    Stop,
}

/// What the driver must do after a step.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    /// Nothing.
    None,
    /// Dial (closing any current connection first).
    Dial,
    /// Wait, then feed [`Input::RetryNow`].
    Wait(Duration),
    /// Close the current connection (and wait for the user).
    Close,
}

/// Exponential backoff between failed dials.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Backoff {
    /// The first delay.
    pub base: Duration,
    /// The longest delay.
    pub max: Duration,
    /// The shortest delay after the host said its daemon stopped.
    pub host_stopped: Duration,
}

impl Default for Backoff {
    fn default() -> Self {
        Backoff {
            base: Duration::from_millis(500),
            max: Duration::from_secs(30),
            host_stopped: Duration::from_secs(5),
        }
    }
}

impl Backoff {
    /// The delay after the `attempt`th consecutive failure (1-based).
    pub fn delay(&self, attempt: u32) -> Duration {
        let shift = attempt.saturating_sub(1).min(16);
        self.base.saturating_mul(1u32 << shift).min(self.max)
    }
}

/// The connection state machine: no I/O, no clock. Feed it [`Input`]s, do
/// the [`Effect`] it returns.
#[derive(Debug, Clone)]
pub struct Fsm {
    state: ConnState,
    attempt: u32,
    backoff: Backoff,
    required: Option<Mode>,
}

impl Fsm {
    /// A machine in [`ConnState::Idle`]; `required`: the lowest mode this
    /// connection accepts.
    pub fn new(backoff: Backoff, required: Option<Mode>) -> Self {
        Fsm {
            state: ConnState::Idle,
            attempt: 0,
            backoff,
            required,
        }
    }

    /// The current state.
    pub fn state(&self) -> &ConnState {
        &self.state
    }

    /// One transition.
    pub fn step(&mut self, input: Input) -> Effect {
        use ConnState as S;
        match input {
            Input::Stop => {
                self.state = S::Stopped;
                Effect::Close
            }
            Input::Start => {
                if self.state == S::Stopped {
                    return Effect::None;
                }
                self.attempt = 1;
                self.state = S::Connecting { attempt: 1 };
                Effect::Dial
            }
            Input::RetryNow => match self.state {
                S::Offline { .. } => {
                    self.attempt += 1;
                    self.state = S::Connecting {
                        attempt: self.attempt,
                    };
                    Effect::Dial
                }
                _ => Effect::None,
            },
            Input::Connected { transport, mode } => match self.state {
                S::Connecting { .. } => {
                    self.attempt = 0;
                    if let Some(req) = self.required {
                        if rank(mode) < rank(req) {
                            self.state = S::ModeTooLow {
                                reason: format!("this device is {mode} here; {req} is needed"),
                                required: Some(req),
                                granted: Some(mode),
                            };
                            return Effect::Close;
                        }
                    }
                    self.state = S::Online { transport, mode };
                    Effect::None
                }
                // A dial that finished after a stop or a newer start.
                _ => Effect::Close,
            },
            Input::Failed(e) => match self.state {
                S::Connecting { .. } => self.on_error(e, false),
                _ => Effect::None,
            },
            Input::Lost(e) => match self.state {
                S::Online { .. } => self.on_error(e, true),
                _ => Effect::None,
            },
        }
    }

    fn on_error(&mut self, e: Error, was_online: bool) -> Effect {
        use ConnState as S;
        let reason = e.to_string();
        match e {
            Error::Revoked(r) => {
                self.state = S::Revoked { reason: r };
                Effect::Close
            }
            Error::NotPaired(r) => {
                self.state = S::NotPaired { reason: r };
                Effect::Close
            }
            Error::VersionMismatch(r) => {
                self.state = S::Incompatible { reason: r };
                Effect::Close
            }
            Error::ModeTooLow(r) => {
                self.state = S::ModeTooLow {
                    reason: r,
                    required: self.required,
                    granted: None,
                };
                Effect::Close
            }
            // The host changed the mode, or a live connection just dropped:
            // dial again at once.
            Error::ModeChanged(_) | Error::Closed(_) | Error::Unreachable(_) if was_online => {
                self.attempt = 1;
                self.state = S::Connecting { attempt: 1 };
                Effect::Dial
            }
            Error::ModeChanged(_) if !was_online => {
                self.attempt += 1;
                self.state = S::Connecting {
                    attempt: self.attempt,
                };
                Effect::Dial
            }
            e => {
                if was_online {
                    self.attempt = 1;
                }
                let mut d = self.backoff.delay(self.attempt.max(1));
                if matches!(e, Error::HostStopped(_)) {
                    d = d.max(self.backoff.host_stopped);
                }
                self.state = S::Offline {
                    attempt: self.attempt.max(1),
                    retry_in_ms: d.as_millis() as u64,
                    reason,
                };
                Effect::Wait(d)
            }
        }
    }
}

/// A successful dial.
pub struct Connected {
    /// The operator connection.
    pub transport: Arc<dyn Transport>,
    /// The mode it effectively has ([`effective_mode`]).
    pub mode: Mode,
}

/// Dials a host. [`SdkConnector`] is the real one; tests pass fakes.
pub trait Connector: Send + Sync + 'static {
    /// One dial.
    fn connect(&self) -> BoxFut<'_, Result<Connected>>;
}

/// Dials a saved [`Machine`] with the SDK: over its own transport, then, for
/// an iroh machine that is unreachable, over each lite fallback address.
#[derive(Debug, Clone)]
pub struct SdkConnector {
    /// The device.
    pub client: Client,
    /// The host.
    pub machine: Machine,
    /// Lite addresses to try when iroh fails to reach the host.
    pub lite_fallback: Vec<LiteAddr>,
}

impl SdkConnector {
    async fn dial(&self) -> Result<SdkTransport> {
        let first = async {
            let session = self.client.connect(&self.machine).await?;
            SdkTransport::open(session).await
        }
        .await;
        let err = match first {
            Ok(t) => return Ok(t),
            Err(e) => e,
        };
        // Only fall back when the host could not be reached at all: a
        // refusal (revoked, not paired) would be the same over lite.
        if self.machine.is_lite() || !matches!(err, Error::Unreachable(_) | Error::Closed(_)) {
            return Err(err);
        }
        for addr in &self.lite_fallback {
            let r = async {
                let session = self.client.connect_lite(addr, &self.machine.id)?;
                SdkTransport::open(session).await
            }
            .await;
            match r {
                Ok(t) => return Ok(t),
                Err(Error::Unreachable(_)) => continue,
                Err(e) => return Err(e),
            }
        }
        Err(err)
    }
}

impl Connector for SdkConnector {
    fn connect(&self) -> BoxFut<'_, Result<Connected>> {
        Box::pin(async move {
            let t = self.dial().await?;
            let tools = t.tool_names().await?;
            let mode = effective_mode(self.machine.mode, &tools);
            Ok(Connected {
                transport: Arc::new(t),
                mode,
            })
        })
    }
}

/// How a [`Connection`] behaves.
#[derive(Debug, Clone)]
pub struct ConnectOptions {
    /// Scope the published [`Remote`] to this project.
    pub project: Option<String>,
    /// The lowest mode accepted ([`ConnState::ModeTooLow`] below it).
    pub required_mode: Option<Mode>,
    /// How often to ping while online (`None`: never; dropped connections
    /// are then noticed by the next failing call).
    pub ping_every: Option<Duration>,
    /// Delays between failed dials.
    pub backoff: Backoff,
}

impl Default for ConnectOptions {
    fn default() -> Self {
        ConnectOptions {
            project: None,
            required_mode: None,
            ping_every: Some(Duration::from_secs(20)),
            backoff: Backoff::default(),
        }
    }
}

enum Cmd {
    Reconnect,
    Stop,
}

/// A connection that keeps itself up: dials, reconnects with backoff,
/// stops on revoke. Watch [`Connection::watch_state`] and
/// [`Connection::watch_remote`]; the `Remote` is `Some` only while online.
/// Dropping it stops the connection.
#[derive(Debug)]
pub struct Connection {
    state: watch::Receiver<ConnState>,
    remote: watch::Receiver<Option<Remote>>,
    cmd: mpsc::UnboundedSender<Cmd>,
}

impl Connection {
    /// Starts dialling with `connector` in a background task.
    pub fn spawn(connector: Arc<dyn Connector>, opts: ConnectOptions) -> Connection {
        let (state_tx, state) = watch::channel(ConnState::Idle);
        let (remote_tx, remote) = watch::channel(None);
        let (cmd, cmd_rx) = mpsc::unbounded_channel();
        tokio::spawn(drive(connector, opts, state_tx, remote_tx, cmd_rx));
        Connection { state, remote, cmd }
    }

    /// The state now.
    pub fn state(&self) -> ConnState {
        self.state.borrow().clone()
    }

    /// A receiver of every state change.
    pub fn watch_state(&self) -> watch::Receiver<ConnState> {
        self.state.clone()
    }

    /// The connected host now (`None` unless online).
    pub fn remote(&self) -> Option<Remote> {
        self.remote.borrow().clone()
    }

    /// A receiver of the connected host as it changes.
    pub fn watch_remote(&self) -> watch::Receiver<Option<Remote>> {
        self.remote.clone()
    }

    /// Dial again now (also leaves a terminal state, e.g. after re-pairing).
    pub fn reconnect(&self) {
        let _ = self.cmd.send(Cmd::Reconnect);
    }

    /// Close and stop for good.
    pub fn stop(&self) {
        let _ = self.cmd.send(Cmd::Stop);
    }

    /// Waits until online (the `Remote`) or a terminal state (its error).
    pub async fn wait_online(&self) -> Result<Remote> {
        let mut rx = self.state.clone();
        loop {
            let st = rx.borrow_and_update().clone();
            match st {
                ConnState::Online { .. } => {
                    if let Some(r) = self.remote() {
                        return Ok(r);
                    }
                }
                ConnState::Revoked { reason } => return Err(Error::Revoked(reason)),
                ConnState::NotPaired { reason } => return Err(Error::NotPaired(reason)),
                ConnState::ModeTooLow { reason, .. } => return Err(Error::ModeTooLow(reason)),
                ConnState::Incompatible { reason } => return Err(Error::VersionMismatch(reason)),
                ConnState::Stopped => return Err(Error::Closed("connection stopped".into())),
                _ => {}
            }
            if rx.changed().await.is_err() {
                return Err(Error::Closed("connection task ended".into()));
            }
        }
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        // The task closes the transport and ends.
        let _ = self.cmd.send(Cmd::Stop);
    }
}

async fn drive(
    connector: Arc<dyn Connector>,
    opts: ConnectOptions,
    state_tx: watch::Sender<ConnState>,
    remote_tx: watch::Sender<Option<Remote>>,
    mut cmd: mpsc::UnboundedReceiver<Cmd>,
) {
    let mut fsm = Fsm::new(opts.backoff, opts.required_mode);
    let mut effect = fsm.step(Input::Start);
    let mut current: Option<Arc<dyn Transport>> = None;
    // Health reports carry the generation of the connection they came from,
    // so a late report from an old connection is ignored.
    let mut generation: u64 = 0;
    let (health_tx, mut health_rx) = mpsc::unbounded_channel::<(u64, Error)>();

    loop {
        state_tx.send_replace(fsm.state().clone());
        let input = match effect {
            Effect::Dial => {
                close(&mut current, &remote_tx).await;
                tokio::select! {
                    r = connector.connect() => match r {
                        Ok(c) => {
                            let transport = c.transport.kind();
                            current = Some(c.transport);
                            Input::Connected { transport, mode: c.mode }
                        }
                        Err(e) => Input::Failed(e),
                    },
                    c = cmd.recv() => cmd_input(c),
                }
            }
            Effect::Wait(d) => {
                tokio::select! {
                    _ = tokio::time::sleep(d) => Input::RetryNow,
                    c = cmd.recv() => cmd_input(c),
                }
            }
            Effect::Close => {
                close(&mut current, &remote_tx).await;
                if *fsm.state() == ConnState::Stopped {
                    return;
                }
                cmd_input(cmd.recv().await)
            }
            Effect::None if fsm.state().is_online() => {
                let ping = async {
                    match opts.ping_every {
                        Some(every) => {
                            tokio::time::sleep(every).await;
                            Some(())
                        }
                        None => std::future::pending().await,
                    }
                };
                tokio::select! {
                    h = health_rx.recv() => match h {
                        Some((g, e)) if g == generation => Input::Lost(e),
                        _ => { effect = Effect::None; continue; }
                    },
                    _ = ping => {
                        let t = current.clone();
                        match t {
                            Some(t) => match t.ping().await {
                                Err(e) if is_connection_error(&e) => Input::Lost(e),
                                _ => { effect = Effect::None; continue; }
                            },
                            None => { effect = Effect::None; continue; }
                        }
                    }
                    c = cmd.recv() => cmd_input(c),
                }
            }
            Effect::None => cmd_input(cmd.recv().await),
        };
        let was_online = fsm.state().is_online();
        effect = fsm.step(input);
        if fsm.state().is_online() && !was_online {
            generation += 1;
            if let Some(t) = &current {
                let g = generation;
                let (tx, mut rx) = mpsc::unbounded_channel::<Error>();
                let fwd = health_tx.clone();
                tokio::spawn(async move {
                    while let Some(e) = rx.recv().await {
                        if fwd.send((g, e)).is_err() {
                            return;
                        }
                    }
                });
                let mut r = Remote::new(t.clone()).with_health(tx);
                if let Some(p) = &opts.project {
                    r = r.with_project(p.clone());
                }
                remote_tx.send_replace(Some(r));
            }
        }
    }
}

fn cmd_input(c: Option<Cmd>) -> Input {
    match c {
        Some(Cmd::Reconnect) => Input::Start,
        Some(Cmd::Stop) | None => Input::Stop,
    }
}

async fn close(current: &mut Option<Arc<dyn Transport>>, remote_tx: &watch::Sender<Option<Remote>>) {
    remote_tx.send_replace(None);
    if let Some(t) = current.take() {
        t.close().await;
    }
}
