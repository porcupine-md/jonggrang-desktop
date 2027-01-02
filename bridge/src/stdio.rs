//! The stdio transport: `jonggrang mcp --operator` run as a child process,
//! on this computer ([`TransportKind::Local`]) or on another one over SSH
//! ([`TransportKind::Ssh`], like `jonggrang attach --remote user@host`).
//! It speaks newline-delimited JSON-RPC (MCP) on the child's stdin/stdout.
//!
//! - Requests are concurrent and matched by id by a reader task. At
//!   `initialize` the client offers `capabilities.experimental
//!   ["jonggrang/events"]`.
//! - A 0.52 host ([`StdioTransport::concurrent`]: its `initialize` reply
//!   advertises `jonggrang/pane` streams) answers requests concurrently:
//!   `events_wait` runs on the one child, a dropped call is cancelled
//!   (`notifications/cancelled`), events are pushed (`events/subscribe` ->
//!   `notifications/jonggrang/events`, [`Transport::event_feed`]) and panes
//!   stream (`pane/subscribe` -> `pane/output`, [`Transport::pane_stream`]).
//! - Older hosts answer one process's requests one at a time, so
//!   `events_wait` long-polls ([`LONG_POLL_TOOLS`]) go to a second child,
//!   started on first use; no push and no pane stream there
//!   ([`crate::Remote::subscribe`] long-polls, pane views poll `pane_read`).
//! - A child that exits fails every waiting call with a connection error,
//!   so the [`crate::Connection`] reconnects with its backoff. Exit codes
//!   and the stderr tail become clear errors ([`classify_exit`]); the
//!   message starts with a `[code]` ([`stdio_code`]).
//!
//! Desktop only: on iOS and Android [`StdioConnector::connect`] fails with
//! `[unsupported]`.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use jonggrang_sdk::{
    Error, EventFilter as SdkEventFilter, Grant, Mode, PaneEvent, PaneOptions, Result, Value,
    MCP_VERSIONS,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::{mpsc, oneshot};

use crate::conn::{effective_mode, Connected, Connector};
use crate::transport::{
    is_long_poll, BoxFut, EventFeed, FeedGuard, PaneWatch, Transport, TransportKind,
};

/// The capability key of pushed events (`capabilities.experimental`).
pub const EVENTS_CAPABILITY: &str = "jonggrang/events";
/// The capability key of pane streams over the operator connection.
pub const PANE_CAPABILITY: &str = "jonggrang/pane";
/// The notification that carries a push subscription's events.
pub const EVENTS_NOTIFICATION: &str = "notifications/jonggrang/events";
/// The notification that carries a `pane/subscribe` stream's output.
pub const PANE_NOTIFICATION: &str = "pane/output";

/// `pane/output` frames kept for a stream whose `pane/subscribe` reply is
/// still on its way (beyond that they are dropped).
const ORPHAN_FRAMES: usize = 512;

/// How long the child may take to answer `initialize` (an SSH login included).
pub const STDIO_INIT_TIMEOUT: Duration = Duration::from_secs(30);

/// Lines of the child's stderr kept for error messages.
const STDERR_LINES: usize = 20;

/// The codes [`stdio_code`] finds at the start of a stdio error's message.
pub const STDIO_CODES: &[&str] = &[
    "ssh_missing",
    "ssh_auth",
    "ssh_host_key",
    "unreachable",
    "jonggrang_missing",
    "jonggrang_old",
    "exited",
    "startup",
    "unsupported",
];

/// The `[code]` of an error made by the stdio transport (`ssh_missing`,
/// `ssh_auth`, `ssh_host_key`, `unreachable`, `jonggrang_missing`,
/// `jonggrang_old`, `exited`, `unsupported`), if it is one.
pub fn stdio_code(e: &Error) -> Option<&'static str> {
    let text = match e {
        Error::NotPaired(s)
        | Error::Unreachable(s)
        | Error::Refused(s)
        | Error::VersionMismatch(s)
        | Error::Closed(s)
        | Error::Invalid(s) => s,
        _ => return None,
    };
    let code = text.strip_prefix('[')?.split(']').next()?;
    STDIO_CODES.iter().copied().find(|c| *c == code)
}

/// The command a stdio connection runs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StdioCommand {
    /// `ssh`, the jonggrang binary, or any operator server (tests).
    pub program: PathBuf,
    /// Its arguments.
    pub args: Vec<String>,
    /// [`TransportKind::Ssh`] or [`TransportKind::Local`] (it decides how
    /// failures read).
    pub kind: TransportKind,
    /// The SSH target, for messages (empty for local).
    pub target: String,
}

/// The remote command run over SSH: `jonggrang mcp --operator`, from
/// `~/.local/bin` when jonggrang is not on the non-login `PATH`.
pub const SSH_REMOTE_COMMAND: &str = "sh -lc 'command -v jonggrang >/dev/null 2>&1 && exec jonggrang mcp --operator || exec \"$HOME/.local/bin/jonggrang\" mcp --operator'";

/// Quotes `s` for a POSIX shell: `'…'`, with each `'` written `'\''`.
pub fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// The remote command run over SSH, scoped to candi session `session` when
/// given (`jonggrang mcp --operator --session S`). `S` is quoted twice: once
/// for `sh -lc`, once for the remote login shell that runs the whole line.
/// Without a session it is [`SSH_REMOTE_COMMAND`].
pub fn ssh_remote_command(session: Option<&str>) -> String {
    let Some(s) = session else {
        return SSH_REMOTE_COMMAND.to_owned();
    };
    let q = shell_quote(s);
    let inner = format!(
        "command -v jonggrang >/dev/null 2>&1 && exec jonggrang mcp --operator --session {q} || exec \"$HOME/.local/bin/jonggrang\" mcp --operator --session {q}"
    );
    format!("sh -lc {}", shell_quote(&inner))
}

/// Checks a candi session name for [`StdioCommand::with_session`]: trimmed;
/// empty means none (`None`: the host's default, `$CANDI_SESSION` else
/// `default`). Refuses control characters, a leading `-` and names over 128
/// bytes. Anything else is passed on, quoted.
pub fn check_session(session: Option<&str>) -> Result<Option<String>> {
    let Some(s) = session.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let bad = |why: &str| Error::Invalid(format!("bad candi session {s:?}: {why}"));
    if s.chars().any(char::is_control) {
        return Err(bad("no control characters"));
    }
    if s.starts_with('-') {
        return Err(bad("it may not start with '-'"));
    }
    if s.len() > 128 {
        return Err(bad("longer than 128 bytes"));
    }
    Ok(Some(s.to_owned()))
}

/// A parsed SSH target: `user@host`, `host:port`, `[v6]:port` or a
/// `~/.ssh/config` alias.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SshTarget {
    /// `user@host` or the alias, as ssh takes it.
    pub dest: String,
    /// The port, when given.
    pub port: Option<u16>,
}

impl SshTarget {
    /// Parses `user@host[:port]` or an alias. Refuses whitespace, a
    /// leading `-` (an ssh option) and an empty host.
    pub fn parse(s: &str) -> Result<SshTarget> {
        let s = s.trim();
        let bad = |why: &str| Error::Invalid(format!("bad ssh target {s:?}: {why}"));
        if s.is_empty() {
            return Err(bad("empty"));
        }
        if s.starts_with('-') {
            return Err(bad("it may not start with '-'"));
        }
        if s.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(bad("no spaces"));
        }
        let (user, hostport) = match s.rsplit_once('@') {
            Some((u, h)) if !u.is_empty() => (Some(u), h),
            Some(_) => return Err(bad("empty user")),
            None => (None, s),
        };
        let (host, port) = if let Some(rest) = hostport.strip_prefix('[') {
            let (h, after) = rest.split_once(']').ok_or_else(|| bad("missing ']'"))?;
            let port = match after.strip_prefix(':') {
                Some(p) => Some(p.parse::<u16>().map_err(|_| bad("bad port"))?),
                None if after.is_empty() => None,
                None => return Err(bad("junk after ']'")),
            };
            (h.to_owned(), port)
        } else {
            match hostport.split_once(':') {
                Some((h, p)) if !p.contains(':') => {
                    (h.to_owned(), Some(p.parse::<u16>().map_err(|_| bad("bad port"))?))
                }
                // A bare IPv6 address without brackets: no port.
                Some(_) => (hostport.to_owned(), None),
                None => (hostport.to_owned(), None),
            }
        };
        if host.is_empty() || host.starts_with('-') {
            return Err(bad("empty host"));
        }
        let dest = match user {
            Some(u) => format!("{u}@{host}"),
            None => host,
        };
        Ok(SshTarget { dest, port })
    }
}

impl StdioCommand {
    /// `ssh -T -o BatchMode=yes … <target> <remote jonggrang mcp --operator>`.
    /// `ssh` is the ssh binary (`None`: `ssh` on `PATH`). Never forwards
    /// the agent, X11 or ports; never asks for a password.
    pub fn ssh(target: &str, ssh: Option<&Path>) -> Result<StdioCommand> {
        let t = SshTarget::parse(target)?;
        let mut args: Vec<String> = [
            "-T",
            "-a",
            "-x",
            "-o",
            "BatchMode=yes",
            "-o",
            "ForwardAgent=no",
            "-o",
            "ClearAllForwardings=yes",
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ConnectTimeout=15",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        if let Some(p) = t.port {
            args.push("-p".into());
            args.push(p.to_string());
        }
        args.push("--".into());
        args.push(t.dest);
        args.push(SSH_REMOTE_COMMAND.into());
        Ok(StdioCommand {
            program: ssh.map(Path::to_path_buf).unwrap_or_else(|| "ssh".into()),
            args,
            kind: TransportKind::Ssh,
            target: target.trim().to_owned(),
        })
    }

    /// `<jonggrang> mcp --operator` on this computer.
    pub fn local(jonggrang: &Path) -> StdioCommand {
        StdioCommand {
            program: jonggrang.to_path_buf(),
            args: vec!["mcp".into(), "--operator".into()],
            kind: TransportKind::Local,
            target: String::new(),
        }
    }

    /// Scopes the operator server to candi session `session` (`--session
    /// S`, like `jonggrang attach -s S`). `None` leaves the host's default.
    /// For ssh the remote command is rebuilt with `S` shell-quoted.
    pub fn with_session(mut self, session: Option<&str>) -> StdioCommand {
        let Some(s) = session else { return self };
        match self.kind {
            TransportKind::Ssh => {
                if let Some(last) = self.args.last_mut() {
                    *last = ssh_remote_command(Some(s));
                }
            }
            _ => {
                self.args.push("--session".into());
                self.args.push(s.to_owned());
            }
        }
        self
    }

    fn what(&self) -> String {
        match self.kind {
            TransportKind::Ssh => format!("ssh {}", self.target),
            _ => "the local jonggrang".into(),
        }
    }
}

/// Finds the local jonggrang: `override_path` when given (and it exists),
/// else `jonggrang` on `PATH`, else `~/.local/bin/jonggrang` (a GUI app on
/// macOS has a short `PATH`).
pub fn find_jonggrang(override_path: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = override_path {
        return is_exe(p).then(|| p.to_path_buf());
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let p = dir.join("jonggrang");
            if is_exe(&p) {
                return Some(p);
            }
        }
    }
    let home = std::env::var_os("HOME").filter(|h| !h.is_empty())?;
    let p = PathBuf::from(home).join(".local/bin/jonggrang");
    is_exe(&p).then_some(p)
}

fn is_exe(p: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(p)
            .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        p.is_file()
    }
}

/// One saved SSH machine of `jonggrang machine list --json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedSshMachine {
    /// The profile id.
    #[serde(default)]
    pub id: String,
    /// Its label.
    #[serde(default)]
    pub label: String,
    /// The ssh target.
    pub target: String,
    /// The remote candi session.
    #[serde(default)]
    pub session: String,
    /// Enabled in jonggrang.
    #[serde(default)]
    pub enabled: bool,
}

/// The error for a child that ended (or could not start): from how it
/// exited and the tail of its stderr. Pure, for tests.
///
/// - ssh exit 255: `[ssh_host_key]` (host key unknown or changed) and
///   `[ssh_auth]` (key refused; BatchMode means no password prompt) are
///   [`Error::NotPaired`] (no automatic retry); anything else
///   `[unreachable]` ([`Error::Unreachable`], retried).
/// - exit 127 / "not found": `[jonggrang_missing]` ([`Error::Refused`]).
/// - clap's "unexpected argument '--operator'": `[jonggrang_old]`
///   ([`Error::VersionMismatch`]).
/// - jonggrang 0.54's startup line `{"jonggrang_error": {code, message,
///   hint}}` (exit 80-88), when present, wins over the text matching below:
///   `[startup] <code>: <message> (hint: <hint>)`, as
///   [`Error::VersionMismatch`] for code `version` (no retry), else
///   [`Error::Refused`] (retried with backoff: `not_running` may pass).
/// - otherwise `[exited]` ([`Error::Closed`]): reconnect.
pub fn classify_exit(cmd_kind: TransportKind, what: &str, code: Option<i32>, stderr: &str) -> Error {
    if let Some(e) = startup_reason(stderr, code) {
        return e;
    }
    let tail = stderr.trim();
    let with_tail = |msg: String| {
        if tail.is_empty() {
            msg
        } else {
            format!("{msg} (stderr: {tail})")
        }
    };
    let has = |s: &str| stderr.to_ascii_lowercase().contains(&s.to_ascii_lowercase());
    if has("unexpected argument '--operator'") || has("unrecognized option '--operator'") {
        return Error::VersionMismatch(with_tail(format!(
            "[jonggrang_old] the jonggrang of {what} has no `mcp --operator`: update it to 0.48 or later"
        )));
    }
    let ssh = cmd_kind == TransportKind::Ssh;
    if ssh && code == Some(255) {
        if has("host key verification failed")
            || has("remote host identification has changed")
            || has("host key is known")
            || has("no matching host key")
        {
            return Error::NotPaired(with_tail(format!(
                "[ssh_host_key] {what}: the host key is not trusted. The app runs ssh with BatchMode \
                 and never asks: connect once with `ssh` in a terminal to accept the key"
            )));
        }
        if has("permission denied") || has("too many authentication failures") || has("no more authentication methods") {
            return Error::NotPaired(with_tail(format!(
                "[ssh_auth] {what}: login refused. The app runs ssh with BatchMode (no password \
                 prompt) and never forwards your agent: set up key login (ssh-copy-id) or an \
                 IdentityFile in ~/.ssh/config"
            )));
        }
        return Error::Unreachable(with_tail(format!("[unreachable] {what}: the host cannot be reached")));
    }
    if code == Some(127) || has("jonggrang: not found") || has("jonggrang: command not found") || has("jonggrang: no such file") {
        return Error::Refused(with_tail(format!(
            "[jonggrang_missing] jonggrang is not installed on {} (not on PATH, nor ~/.local/bin/jonggrang)",
            if ssh { "the host" } else { "this computer" }
        )));
    }
    let how = match code {
        Some(c) => format!("exit code {c}"),
        None => "killed".into(),
    };
    Error::Closed(with_tail(format!("[exited] the operator server of {what} ended ({how})")))
}

/// The `[startup]` error from the last `{"jonggrang_error": …}` line of a
/// 0.54+ operator server's stderr (docs/operator-mcp.md, Startup
/// failures), else `None` (older hosts, ssh's own failures). The text is
/// `[startup] <code>: <message> (hint: <hint>)`; the hint part is left out
/// when empty. Only the server's message and hint are kept, not the rest of
/// stderr (its human line says the same).
pub fn startup_reason(stderr: &str, exit_code: Option<i32>) -> Option<Error> {
    let e = stderr.lines().rev().find_map(|l| jonggrang_sdk::startup_error(l, exit_code))?;
    let jonggrang_sdk::Error::Startup { code, message, hint, .. } = e else {
        return None;
    };
    let message = message.trim();
    let hint = hint.trim();
    let text = if hint.is_empty() {
        format!("[startup] {code}: {message}")
    } else {
        format!("[startup] {code}: {message} (hint: {hint})")
    };
    Some(if code == "version" { Error::VersionMismatch(text) } else { Error::Refused(text) })
}

type Pending = Arc<Mutex<Option<HashMap<u64, oneshot::Sender<Result<Value>>>>>>;
type Stdin = Arc<tokio::sync::Mutex<Option<tokio::process::ChildStdin>>>;

/// One event of a push subscription and the cursor after it.
pub type PushItem = (Result<Value>, Option<String>);

/// Where the reader sends notifications: push subscriptions by id, pane
/// streams by id (frames of a stream not registered yet wait in `orphans`).
#[derive(Default)]
struct Sinks {
    events: HashMap<String, mpsc::UnboundedSender<PushItem>>,
    panes: HashMap<String, mpsc::UnboundedSender<Result<PaneEvent>>>,
    orphans: HashMap<String, Vec<Value>>,
    closed: HashSet<String>,
    /// Why the child ended, once it did: new sinks get it at once.
    dead: Option<Error>,
}

impl Sinks {
    /// Routes one server notification (pure apart from the channels).
    fn route(&mut self, method: &str, p: &Value) {
        match method {
            EVENTS_NOTIFICATION => {
                let Some(sub) = p.get("subscription").and_then(Value::as_str) else { return };
                let Some(tx) = self.events.get(sub) else { return };
                let cursor = p.get("cursor").and_then(Value::as_str).map(str::to_owned);
                let events = p.get("events").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
                // As the SDK's send_page: the cursor goes only with the last
                // item of the page, so a feed dropped partway through it
                // resumes from the previous page's cursor, not past the rest.
                if p.get("reset").and_then(Value::as_bool).unwrap_or(false) {
                    let after = events.is_empty().then(|| cursor.clone()).flatten();
                    let _ = tx.send((Ok(json!({"kind": "reset", "cursor": cursor})), after));
                }
                let n = events.len();
                for (i, ev) in events.iter().enumerate() {
                    let after = if i + 1 == n { cursor.clone() } else { None };
                    let _ = tx.send((Ok(ev.clone()), after));
                }
            }
            PANE_NOTIFICATION => {
                let Some(stream) = p.get("stream").and_then(Value::as_str) else { return };
                if let Some(tx) = self.panes.get(stream) {
                    if let Some(ev) = decode_pane_output(p) {
                        let _ = tx.send(ev);
                    }
                } else if !self.closed.contains(stream) {
                    let q = self.orphans.entry(stream.to_owned()).or_default();
                    if q.len() < ORPHAN_FRAMES {
                        q.push(p.clone());
                    }
                }
            }
            _ => {}
        }
    }

    /// The child ended: every sink gets `err` and is dropped.
    fn end(&mut self, err: &Error) {
        for (_, tx) in self.events.drain() {
            let _ = tx.send((Err(err.clone()), None));
        }
        for (_, tx) in self.panes.drain() {
            let _ = tx.send(Err(err.clone()));
        }
        self.orphans.clear();
        self.dead = Some(err.clone());
    }
}

/// A `pane/output` notification as a [`PaneEvent`] (as the SDK decodes
/// it); `None` for a kind this bridge does not know. `error` is
/// [`Error::Refused`] with the host's message.
pub fn decode_pane_output(p: &Value) -> Option<Result<PaneEvent>> {
    let kind = p.get("kind").and_then(Value::as_str)?;
    let num = |k: &str| p.get(k).and_then(Value::as_u64).and_then(|n| u16::try_from(n).ok());
    Some(match kind {
        "snapshot" => p
            .get("snapshot")
            .cloned()
            .ok_or_else(|| Error::Protocol("pane snapshot: missing".into()))
            .and_then(|s| {
                serde_json::from_value(s).map_err(|e| Error::Protocol(format!("pane snapshot: {e}")))
            })
            .map(PaneEvent::Snapshot),
        "data" => p
            .get("b64")
            .and_then(Value::as_str)
            .and_then(b64_decode)
            .map(PaneEvent::Data)
            .ok_or_else(|| Error::Protocol("bad pane data notification".into())),
        "resize" => match (num("cols"), num("rows")) {
            (Some(cols), Some(rows)) => Ok(PaneEvent::Resize { cols, rows }),
            _ => Err(Error::Protocol("bad pane resize notification".into())),
        },
        "exit" => Ok(PaneEvent::Exit),
        "lagged" => Ok(PaneEvent::Lagged),
        "error" => Err(Error::Refused(
            p.get("message")
                .and_then(Value::as_str)
                .unwrap_or("pane stream failed")
                .to_owned(),
        )),
        _ => return None,
    })
}

/// Standard base64 (padding optional); `None` on a bad character.
fn b64_decode(s: &str) -> Option<Vec<u8>> {
    let val = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        } as u32)
    };
    let bytes: Vec<u8> = s.bytes().filter(|c| !c.is_ascii_whitespace()).collect();
    let bytes = bytes.strip_suffix(b"==").or_else(|| bytes.strip_suffix(b"=")).unwrap_or(&bytes);
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        if chunk.len() == 1 {
            return None;
        }
        let mut n = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            n |= val(c)? << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

/// True after the last event of a pane stream.
fn pane_is_last(ev: &Result<PaneEvent>) -> bool {
    !matches!(
        ev,
        Ok(PaneEvent::Snapshot(_) | PaneEvent::Data(_) | PaneEvent::Resize { .. })
    )
}

/// One child process and its JSON-RPC session.
struct Child {
    stdin: Stdin,
    pending: Pending,
    sinks: Arc<Mutex<Sinks>>,
    /// The host pushes events (`jonggrang/events.push`).
    push: bool,
    /// The host streams panes (`jonggrang/pane.stream`): a 0.52 host, which
    /// also answers requests concurrently and takes `notifications/cancelled`.
    panes: bool,
    next_id: AtomicU64,
    proc: Arc<Mutex<Option<tokio::process::Child>>>,
    /// Why it ended, once it did.
    dead: Arc<Mutex<Option<Error>>>,
    reader: tokio::task::JoinHandle<()>,
    init: Value,
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
impl Child {
    async fn spawn(cmd: &StdioCommand, client_name: &str) -> Result<Child> {
        use tokio::io::{AsyncBufReadExt, BufReader};
        use tokio::process::Command;

        let what = cmd.what();
        let mut c = Command::new(&cmd.program);
        c.args(&cmd.args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
        let mut proc = c.spawn().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                match cmd.kind {
                    TransportKind::Ssh => Error::Invalid(format!(
                        "[ssh_missing] ssh is not installed here ({}): install OpenSSH",
                        cmd.program.display()
                    )),
                    _ => Error::Refused(format!(
                        "[jonggrang_missing] jonggrang is not installed on this computer ({})",
                        cmd.program.display()
                    )),
                }
            } else {
                Error::Io(Arc::new(e))
            }
        })?;
        let stdin = proc.stdin.take();
        let stdout = proc.stdout.take().expect("piped stdout");
        let stderr = proc.stderr.take().expect("piped stderr");
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let tail2 = tail.clone();
        let err_task = tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(l)) = lines.next_line().await {
                let mut t = tail2.lock().unwrap();
                if t.len() == STDERR_LINES {
                    t.pop_front();
                }
                t.push_back(l);
            }
        });
        let pending: Pending = Arc::new(Mutex::new(Some(HashMap::new())));
        let sinks: Arc<Mutex<Sinks>> = Arc::default();
        let proc = Arc::new(Mutex::new(Some(proc)));
        let dead: Arc<Mutex<Option<Error>>> = Arc::default();
        let (p2, proc2, dead2, kind) = (pending.clone(), proc.clone(), dead.clone(), cmd.kind);
        let sinks2 = sinks.clone();
        let reader = tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            loop {
                let line = match lines.next_line().await {
                    Ok(Some(l)) => l,
                    _ => break,
                };
                let line = line.trim();
                // A login shell may print to stdout before exec: skip non-JSON.
                if !line.starts_with('{') {
                    continue;
                }
                let Ok(msg) = serde_json::from_str::<Value>(line) else { continue };
                if let Some(method) = msg.get("method").and_then(Value::as_str) {
                    // A notification (pushed events, pane output); server
                    // requests are not used here.
                    if msg.get("id").is_none() {
                        let params = msg.get("params").cloned().unwrap_or(Value::Null);
                        sinks2.lock().unwrap().route(method, &params);
                    }
                    continue;
                }
                let Some(id) = msg.get("id").and_then(Value::as_u64) else { continue };
                let result = match msg.get("error") {
                    Some(e) => Err(Error::Rpc {
                        code: e.get("code").and_then(Value::as_i64).unwrap_or(0),
                        message: e.get("message").and_then(Value::as_str).unwrap_or("").to_owned(),
                        host_code: e.pointer("/data/code").and_then(Value::as_str).map(str::to_owned),
                    }),
                    None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
                };
                let tx = p2.lock().unwrap().as_mut().and_then(|m| m.remove(&id));
                if let Some(tx) = tx {
                    let _ = tx.send(result);
                }
            }
            // stdout closed: the child is ending. Collect its exit and stderr.
            let child = proc2.lock().unwrap().take();
            let err = match child {
                None => Error::Closed("closed by this client".into()),
                Some(mut ch) => {
                    let status = match tokio::time::timeout(Duration::from_secs(3), ch.wait()).await {
                        Ok(Ok(s)) => s.code(),
                        _ => {
                            let _ = ch.start_kill();
                            None
                        }
                    };
                    let _ = tokio::time::timeout(Duration::from_secs(1), err_task).await;
                    let text = tail.lock().unwrap().iter().cloned().collect::<Vec<_>>().join("\n");
                    classify_exit(kind, &what, status, &text)
                }
            };
            *dead2.lock().unwrap() = Some(err.clone());
            sinks2.lock().unwrap().end(&err);
            let waiting = p2.lock().unwrap().take().unwrap_or_default();
            for (_, tx) in waiting {
                let _ = tx.send(Err(err.clone()));
            }
        });
        let mut child = Child {
            stdin: Arc::new(tokio::sync::Mutex::new(stdin)),
            pending,
            sinks,
            push: false,
            panes: false,
            next_id: AtomicU64::new(1),
            proc,
            dead,
            reader,
            init: Value::Null,
        };
        let init = tokio::time::timeout(
            STDIO_INIT_TIMEOUT,
            child.request(
                "initialize",
                json!({
                    "protocolVersion": MCP_VERSIONS[0],
                    "capabilities": {"experimental": {EVENTS_CAPABILITY: {}}},
                    "clientInfo": {"name": client_name, "version": env!("CARGO_PKG_VERSION")},
                }),
            ),
        )
        .await;
        let init = match init {
            Ok(r) => r,
            Err(_) => {
                child.kill();
                Err(Error::Unreachable(format!(
                    "[unreachable] {} did not answer within {}s",
                    cmd.what(),
                    STDIO_INIT_TIMEOUT.as_secs()
                )))
            }
        };
        let init = match init {
            Ok(v) => v,
            Err(e) => {
                child.kill();
                return Err(e);
            }
        };
        let version = init.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
        if !MCP_VERSIONS.contains(&version) {
            child.kill();
            return Err(Error::VersionMismatch(format!(
                "[jonggrang_old] the operator server speaks MCP {version:?}; this app speaks {}",
                MCP_VERSIONS.join(", ")
            )));
        }
        child.notify("notifications/initialized", json!({})).await?;
        let cap = |key: &str, field: &str| {
            init.pointer("/capabilities/experimental")
                .and_then(|x| x.get(key))
                .and_then(|x| x.get(field))
                .and_then(Value::as_bool)
                .unwrap_or(false)
        };
        child.push = cap(EVENTS_CAPABILITY, "push");
        child.panes = cap(PANE_CAPABILITY, "stream");
        child.init = init;
        Ok(child)
    }
}

impl Child {
    fn dead_err(&self) -> Error {
        self.dead
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| Error::Closed("the operator server ended".into()))
    }

    async fn write(&self, msg: &Value) -> Result<()> {
        if write_line(&self.stdin, msg).await {
            Ok(())
        } else {
            Err(self.dead_err())
        }
    }

    async fn notify(&self, method: &str, params: Value) -> Result<()> {
        self.write(&json!({"jsonrpc": "2.0", "method": method, "params": params}))
            .await
    }

    async fn request(&self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        {
            let mut g = self.pending.lock().unwrap();
            match g.as_mut() {
                Some(m) => {
                    m.insert(id, tx);
                }
                None => return Err(self.dead_err()),
            }
        }
        // Dropped before the reply (a cancelled long-poll, a closed view): a
        // 0.52 host is told to stop (`notifications/cancelled`).
        let mut inflight = Inflight {
            id,
            pending: self.pending.clone(),
            stdin: self.panes.then(|| self.stdin.clone()),
            done: false,
        };
        let sent = self
            .write(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await;
        if let Err(e) = sent {
            inflight.done = true;
            if let Some(m) = self.pending.lock().unwrap().as_mut() {
                m.remove(&id);
            }
            // The reader may still be collecting the exit: prefer its reason.
            let _ = tokio::time::timeout(Duration::from_secs(2), async {
                while self.dead.lock().unwrap().is_none() {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            })
            .await;
            return Err(self.dead.lock().unwrap().clone().unwrap_or(e));
        }
        let r = rx.await;
        inflight.done = true;
        r.unwrap_or_else(|_| Err(self.dead_err()))
    }

    async fn call_text(&self, tool: &str, args: Value) -> Result<String> {
        let r = self
            .request("tools/call", json!({"name": tool, "arguments": args}))
            .await?;
        tool_text(tool, &r)
    }

    fn kill(&self) {
        if let Some(mut p) = self.proc.lock().unwrap().take() {
            let _ = p.start_kill();
        }
    }
}

/// Writes one JSON-RPC line; false when stdin is gone (the child ended).
async fn write_line(stdin: &Stdin, msg: &Value) -> bool {
    use tokio::io::AsyncWriteExt;
    let Ok(mut line) = serde_json::to_vec(msg) else { return false };
    line.push(b'\n');
    let mut g = stdin.lock().await;
    let Some(w) = g.as_mut() else { return false };
    if w.write_all(&line).await.is_err() || w.flush().await.is_err() {
        *g = None;
        return false;
    }
    true
}

/// A request waiting for its reply; dropping it early forgets the id and,
/// on a 0.52 host (`stdin` set), sends `notifications/cancelled`.
struct Inflight {
    id: u64,
    pending: Pending,
    stdin: Option<Stdin>,
    done: bool,
}

impl Drop for Inflight {
    fn drop(&mut self) {
        if self.done {
            return;
        }
        if let Some(m) = self.pending.lock().unwrap().as_mut() {
            m.remove(&self.id);
        }
        let (Some(stdin), Ok(rt)) = (self.stdin.take(), tokio::runtime::Handle::try_current()) else {
            return;
        };
        let msg = json!({"jsonrpc": "2.0", "method": "notifications/cancelled",
                         "params": {"requestId": self.id, "reason": "the client stopped waiting"}});
        rt.spawn(async move {
            write_line(&stdin, &msg).await;
        });
    }
}

impl Drop for Child {
    fn drop(&mut self) {
        self.kill();
        self.reader.abort();
    }
}

/// The text of a `tools/call` result; `isError: true` is an error with the
/// host's `jonggrang.code` (as the SDK classifies it).
fn tool_text(tool: &str, r: &Value) -> Result<String> {
    let text = r
        .get("content")
        .and_then(Value::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();
    if !r.get("isError").and_then(Value::as_bool).unwrap_or(false) {
        return Ok(text);
    }
    // 0.53: `data.code` is the stable code, `jonggrang.code` the finer one
    // (older hosts send only that: mapped onto the stable set, as the SDK does).
    let at = |p: &str| r.pointer(p).and_then(Value::as_str).map(str::to_owned);
    let detail = at("/jonggrang/code");
    let code = at("/data/code")
        .or_else(|| detail.as_deref().map(|d| jonggrang_sdk::host_code_of_detail(d).to_owned()));
    if code.as_deref() == Some("mode") || text.contains("runs in read-only mode") {
        return Err(Error::ModeTooLow(text));
    }
    Err(Error::Tool {
        tool: tool.to_owned(),
        message: text,
        code,
        detail,
    })
}

/// A [`Transport`] over a child process's stdio (see the module docs).
pub struct StdioTransport {
    cmd: StdioCommand,
    client_name: String,
    main: Arc<Child>,
    events: tokio::sync::OnceCell<Child>,
    grant: Option<Grant>,
}

impl StdioTransport {
    /// Starts `cmd` and runs the MCP handshake (`initialize`,
    /// `notifications/initialized`).
    pub async fn open(cmd: StdioCommand, client_name: &str) -> Result<StdioTransport> {
        #[cfg(any(target_os = "ios", target_os = "android"))]
        {
            let _ = (cmd, client_name);
            return Err(unsupported());
        }
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        {
            let main = Arc::new(Child::spawn(&cmd, client_name).await?);
            let grant = main
                .init
                .get("jonggrang")
                .and_then(|g| serde_json::from_value(g.clone()).ok());
            Ok(StdioTransport {
                cmd,
                client_name: client_name.to_owned(),
                main,
                events: tokio::sync::OnceCell::new(),
                grant,
            })
        }
    }

    /// The `initialize` result.
    pub fn server_info(&self) -> &Value {
        &self.main.init
    }

    /// The command it runs.
    pub fn command(&self) -> &StdioCommand {
        &self.cmd
    }

    /// Whether the long-poll child was started.
    pub fn has_long_poll_child(&self) -> bool {
        self.events.initialized()
    }

    /// A 0.52 host: it answers requests concurrently (so `events_wait`
    /// stays on the one child) and streams panes. Detected from its
    /// `initialize` reply (`capabilities.experimental["jonggrang/pane"]`),
    /// the one 0.52 addition there (the protocol version did not change).
    /// The same host also streams panes over this connection
    /// (`pane/subscribe`).
    pub fn concurrent(&self) -> bool {
        self.main.panes
    }
}

/// `events/subscribe` parameters for a filter (no `output`, no timeout).
fn subscribe_params(id: &str, f: &SdkEventFilter, cursor: Option<&str>) -> Value {
    let mut p = json!({ "subscription": id });
    let o = p.as_object_mut().expect("object");
    if let Some(c) = cursor {
        o.insert("cursor".into(), json!(c));
    }
    if let Some(x) = &f.project {
        o.insert("project".into(), json!(x));
    }
    if !f.projects.is_empty() {
        o.insert("projects".into(), json!(f.projects));
    }
    if !f.kinds.is_empty() {
        o.insert("kinds".into(), json!(f.kinds));
    }
    if let Some(x) = &f.pane {
        o.insert("pane".into(), json!(x));
    }
    if let Some(x) = &f.session {
        o.insert("session".into(), json!(x));
    }
    p
}

/// Runs `method` on the child behind `weak` in the background, if it is
/// still there (an unsubscribe from a drop).
fn spawn_request(weak: Weak<Child>, method: &'static str, params: Value) {
    let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
    rt.spawn(async move {
        if let Some(c) = weak.upgrade() {
            let _ = c.request(method, params).await;
        }
    });
}

/// The error on platforms without child processes (iOS, Android).
pub fn unsupported() -> Error {
    Error::Invalid("[unsupported] ssh and local connections are desktop only (macOS, Linux)".into())
}

impl Transport for StdioTransport {
    fn call_text<'a>(&'a self, tool: &'a str, args: Value) -> BoxFut<'a, Result<String>> {
        Box::pin(async move {
            // A 0.52 host answers concurrently: a long-poll holds no one up.
            if !is_long_poll(tool) || self.main.panes {
                return self.main.call_text(tool, args).await;
            }
            #[cfg(any(target_os = "ios", target_os = "android"))]
            {
                let _ = args;
                return Err(unsupported());
            }
            #[cfg(not(any(target_os = "ios", target_os = "android")))]
            {
                let ev = self
                    .events
                    .get_or_try_init(|| Child::spawn(&self.cmd, &self.client_name))
                    .await?;
                ev.call_text(tool, args).await
            }
        })
    }

    fn tool_names(&self) -> BoxFut<'_, Result<Vec<String>>> {
        Box::pin(async move {
            let r = self.main.request("tools/list", json!({})).await?;
            Ok(r.get("tools")
                .and_then(Value::as_array)
                .map(|ts| {
                    ts.iter()
                        .filter_map(|t| t.get("name").and_then(Value::as_str).map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default())
        })
    }

    fn tools(&self) -> BoxFut<'_, Result<Vec<Value>>> {
        Box::pin(async move {
            let r = self.main.request("tools/list", json!({})).await?;
            Ok(r.get("tools")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default())
        })
    }

    fn ping(&self) -> BoxFut<'_, Result<()>> {
        Box::pin(async move {
            // The long-poll child dying is a lost connection too.
            if let Some(ev) = self.events.get() {
                if ev.dead.lock().unwrap().is_some() {
                    return Err(ev.dead_err());
                }
            }
            self.main.request("ping", json!({})).await.map(|_| ())
        })
    }

    fn close(&self) -> BoxFut<'_, ()> {
        Box::pin(async move {
            if let Some(ev) = self.events.get() {
                ev.kill();
            }
            self.main.kill();
        })
    }

    fn kind(&self) -> TransportKind {
        self.cmd.kind
    }

    fn grant(&self) -> Option<Grant> {
        self.grant.clone()
    }

    /// The host pushes events over this connection (`events/subscribe`):
    /// only a 0.52 host, older ones answer serially.
    fn pushes_events(&self) -> bool {
        self.main.push && self.main.panes
    }

    fn event_feed(&self, filter: SdkEventFilter, cursor: Option<String>) -> Option<EventFeed> {
        // Push only from a 0.52 host (older ones may advertise it but answer
        // serially); `output` filters are long-poll only.
        if !self.pushes_events() || filter.output.is_some() {
            return None;
        }
        let rt = tokio::runtime::Handle::try_current().ok()?;
        let id = format!(
            "b{}",
            self.main.next_id.fetch_add(1, Ordering::Relaxed)
        );
        let (tx, rx) = mpsc::unbounded_channel();
        {
            let mut g = self.main.sinks.lock().unwrap();
            match &g.dead {
                Some(e) => {
                    let _ = tx.send((Err(e.clone()), None));
                }
                None => {
                    g.events.insert(id.clone(), tx.clone());
                }
            }
        }
        let params = subscribe_params(&id, &filter, cursor.as_deref());
        let child = self.main.clone();
        let task = rt.spawn(async move {
            match child.request("events/subscribe", params).await {
                Ok(r) => {
                    if r.get("reset").and_then(Value::as_bool).unwrap_or(false) {
                        let c = r.get("cursor").and_then(Value::as_str).map(str::to_owned);
                        let _ = tx.send((Ok(json!({"kind": "reset", "cursor": c})), c));
                    }
                }
                Err(e) => {
                    let _ = tx.send((Err(e), None));
                }
            }
        });
        let (sinks, weak) = (self.main.sinks.clone(), Arc::downgrade(&self.main));
        let guard = FeedGuard::new(move || {
            task.abort();
            sinks.lock().unwrap().events.remove(&id);
            spawn_request(weak, "events/unsubscribe", json!({ "subscription": id }));
        });
        Some(EventFeed::Push {
            rx,
            cursor: Arc::new(Mutex::new(cursor)),
            _guard: guard,
        })
    }

    fn pane_stream(&self, opts: PaneOptions) -> BoxFut<'_, Result<PaneWatch>> {
        Box::pin(async move {
            if !self.main.panes {
                return Err(Error::VersionMismatch(
                    "this operator server does not stream panes (before 0.52): poll pane_read".into(),
                ));
            }
            let params = serde_json::to_value(&opts).map_err(|e| Error::Invalid(e.to_string()))?;
            let r = self.main.request("pane/subscribe", params).await?;
            let Some(id) = r.get("stream").and_then(Value::as_str).map(str::to_owned) else {
                return Err(Error::Protocol(format!("pane/subscribe: no stream in {r}")));
            };
            let (sink, mut frames) = mpsc::unbounded_channel();
            {
                let mut g = self.main.sinks.lock().unwrap();
                if let Some(e) = &g.dead {
                    let _ = sink.send(Err(e.clone()));
                } else {
                    for p in g.orphans.remove(&id).unwrap_or_default() {
                        if let Some(ev) = decode_pane_output(&p) {
                            let _ = sink.send(ev);
                        }
                    }
                    g.panes.insert(id.clone(), sink);
                }
            }
            let (sinks, weak) = (self.main.sinks.clone(), Arc::downgrade(&self.main));
            let ended = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let ended2 = ended.clone();
            let guard = FeedGuard::new(move || {
                let mut g = sinks.lock().unwrap();
                g.panes.remove(&id);
                g.orphans.remove(&id);
                g.closed.insert(id.clone());
                drop(g);
                if !ended2.load(Ordering::Relaxed) {
                    spawn_request(weak, "pane/unsubscribe", json!({ "stream": id }));
                }
            });
            let (tx, rx) = mpsc::channel(256);
            let task = tokio::spawn(async move {
                let _guard = guard;
                while let Some(ev) = frames.recv().await {
                    let last = pane_is_last(&ev);
                    if last {
                        ended.store(true, Ordering::Relaxed);
                    }
                    if tx.send(ev).await.is_err() || last {
                        return;
                    }
                }
            });
            Ok(PaneWatch::with_task(rx, task))
        })
    }
}

/// Dials a [`StdioCommand`] for a [`crate::Connection`].
#[derive(Debug, Clone)]
pub struct StdioConnector {
    /// What to run.
    pub cmd: StdioCommand,
    /// The client name the host logs.
    pub client_name: String,
}

impl Connector for StdioConnector {
    fn connect(&self) -> BoxFut<'_, Result<Connected>> {
        Box::pin(async move {
            let t = StdioTransport::open(self.cmd.clone(), &self.client_name).await?;
            // The operator server's default is control; a 0.48 host says.
            let mode = match t.grant() {
                Some(g) => g.mode,
                None => effective_mode(Mode::Control, &t.tool_names().await?),
            };
            Ok(Connected {
                transport: Arc::new(t),
                mode,
            })
        })
    }
}

/// The machines of `jonggrang machine list --json` run with `jonggrang`
/// (empty when it is missing or fails).
pub async fn saved_ssh_machines(jonggrang: Option<&Path>) -> Vec<SavedSshMachine> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        let _ = jonggrang;
        Vec::new()
    }
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        let Some(bin) = jonggrang.map(Path::to_path_buf).or_else(|| find_jonggrang(None)) else {
            return Vec::new();
        };
        let out = tokio::time::timeout(
            Duration::from_secs(10),
            tokio::process::Command::new(bin)
                .args(["machine", "list", "--json"])
                .stdin(std::process::Stdio::null())
                .kill_on_drop(true)
                .output(),
        )
        .await;
        match out {
            Ok(Ok(o)) if o.status.success() => parse_saved_ssh(&String::from_utf8_lossy(&o.stdout)),
            _ => Vec::new(),
        }
    }
}

/// Parses `jonggrang machine list --json` (rows without a target are skipped).
pub fn parse_saved_ssh(text: &str) -> Vec<SavedSshMachine> {
    serde_json::from_str::<Vec<Value>>(text)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| serde_json::from_value::<SavedSshMachine>(v).ok())
        .filter(|m| !m.target.trim().is_empty())
        .collect()
}


/// What `jonggrang machine install <target> --json` did (0.53,
/// [`Bridge::machine_install`](crate::Bridge::machine_install)).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineInstall {
    /// The ssh target.
    #[serde(default)]
    pub target: String,
    /// False when the host was already up to date.
    #[serde(default)]
    pub installed: bool,
    /// The version now on the host.
    #[serde(default)]
    pub version: Option<String>,
    /// Where it is (`~/.local/bin/jonggrang`).
    #[serde(default)]
    pub path: Option<String>,
    /// The version found before, if any.
    #[serde(default)]
    pub was: Option<String>,
    /// `local` (this binary copied) or `release` (downloaded); null when nothing was copied.
    #[serde(default)]
    pub source: Option<String>,
    /// The host's OS/arch.
    #[serde(default)]
    pub platform: Option<String>,
}

/// How long `jonggrang machine install` may take (a release download plus the copy over ssh).
pub const MACHINE_INSTALL_SECS: u64 = 600;

/// Reads what `jonggrang machine install <target> --json` printed and how it
/// exited. Success: its JSON. A failure is `[install_failed] <its error>`
/// ([`Error::Refused`], from `{"error": …}` or the stderr tail), and a local
/// jonggrang before 0.53 (no `install` subcommand) `[install_unsupported]`
/// ([`Error::VersionMismatch`]).
pub fn parse_machine_install(success: bool, stdout: &str, stderr: &str) -> Result<MachineInstall> {
    let json = serde_json::from_str::<Value>(stdout.trim()).ok();
    if success {
        if let Some(v) = json.clone().filter(|v| v.get("error").is_none()) {
            return serde_json::from_value(v).map_err(|e| Error::Invalid(format!("machine install: {e}")));
        }
    }
    let err = json
        .as_ref()
        .and_then(|v| v.get("error"))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| stderr.trim().lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_owned());
    if json.is_none() && (stderr.contains("unrecognized subcommand") || stderr.contains("unexpected argument")) {
        return Err(Error::VersionMismatch(
            "[install_unsupported] this computer's jonggrang has no `machine install` (0.53 or later has)".into(),
        ));
    }
    Err(Error::Refused(format!(
        "[install_failed] {}",
        if err.is_empty() { "jonggrang machine install failed" } else { &err }
    )))
}

/// Runs `jonggrang machine install <target> --json` with `bin` (this
/// computer's jonggrang): installs or updates jonggrang as
/// `~/.local/bin/jonggrang` on the ssh host (0.53, API_GAPS 30). Desktop only.
pub async fn machine_install(bin: &Path, target: &str) -> Result<MachineInstall> {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        let _ = (bin, target);
        Err(unsupported())
    }
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        SshTarget::parse(target)?;
        let out = tokio::time::timeout(
            Duration::from_secs(MACHINE_INSTALL_SECS),
            tokio::process::Command::new(bin)
                .args(["machine", "install", target.trim(), "--json"])
                .stdin(std::process::Stdio::null())
                .kill_on_drop(true)
                .output(),
        )
        .await
        .map_err(|_| Error::Refused("[install_failed] jonggrang machine install timed out".into()))?
        .map_err(|e| Error::Refused(format!("[install_failed] could not run {}: {e}", bin.display())))?;
        parse_machine_install(out.status.success(), &String::from_utf8_lossy(&out.stdout), &String::from_utf8_lossy(&out.stderr))
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_pages_give_the_cursor_only_with_their_last_item() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let mut sinks = Sinks::default();
        sinks.events.insert("s1".into(), tx);
        let page = |events: Value, reset: bool| json!({"subscription": "s1", "cursor": "c9", "reset": reset, "events": events});
        let mut drain = || std::iter::from_fn(|| rx.try_recv().ok()).map(|(_, c)| c).collect::<Vec<_>>();
        sinks.route(EVENTS_NOTIFICATION, &page(json!([{"kind": "a"}, {"kind": "b"}, {"kind": "c"}]), false));
        assert_eq!(drain(), vec![None, None, Some("c9".into())]);
        sinks.route(EVENTS_NOTIFICATION, &page(json!([{"kind": "a"}]), true));
        assert_eq!(drain(), vec![None, Some("c9".into())]);
        sinks.route(EVENTS_NOTIFICATION, &page(json!([]), true));
        assert_eq!(drain(), vec![Some("c9".into())]);
    }

    #[test]
    fn ssh_targets_parse() {
        let p = |s| SshTarget::parse(s).unwrap();
        assert_eq!(p("me@box"), SshTarget { dest: "me@box".into(), port: None });
        assert_eq!(p("me@box:2222"), SshTarget { dest: "me@box".into(), port: Some(2222) });
        assert_eq!(p("alias"), SshTarget { dest: "alias".into(), port: None });
        assert_eq!(p("[::1]:22"), SshTarget { dest: "::1".into(), port: Some(22) });
        assert_eq!(p("u@[fe80::1]"), SshTarget { dest: "u@fe80::1".into(), port: None });
        for bad in ["", "-oProxyCommand=x", "a b", "me@", "@h", "h:port", "u@-x", "h:99999"] {
            assert!(SshTarget::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn ssh_command_is_batch_mode_without_forwarding() {
        let c = StdioCommand::ssh("me@box:2200", None).unwrap();
        assert_eq!(c.program, PathBuf::from("ssh"));
        let a = c.args.join(" ");
        assert!(a.starts_with("-T -a -x -o BatchMode=yes"), "{a}");
        assert!(a.contains("ForwardAgent=no") && a.contains("ServerAliveInterval=15"));
        assert!(a.contains("-p 2200 -- me@box sh -lc"), "{a}");
        assert_eq!(c.args.last().unwrap(), SSH_REMOTE_COMMAND);
        assert_eq!(c.kind, TransportKind::Ssh);
    }

    #[test]
    fn exits_are_classified() {
        let ssh = |code, err: &str| classify_exit(TransportKind::Ssh, "ssh h", Some(code), err);
        let e = ssh(255, "Host key verification failed.");
        assert!(matches!(e, Error::NotPaired(_)));
        assert_eq!(stdio_code(&e), Some("ssh_host_key"));
        let e = ssh(255, "me@h: Permission denied (publickey).");
        assert!(matches!(e, Error::NotPaired(_)));
        assert_eq!(stdio_code(&e), Some("ssh_auth"));
        assert!(e.to_string().contains("BatchMode"));
        assert!(e.to_string().contains("Permission denied"), "keeps the stderr tail");
        for s in [
            "ssh: Could not resolve hostname nope: Name or service not known",
            "ssh: connect to host 10.0.0.9 port 22: Connection refused",
            "ssh: connect to host h port 22: Connection timed out",
        ] {
            let e = ssh(255, s);
            assert!(matches!(e, Error::Unreachable(_)), "{s}");
            assert_eq!(stdio_code(&e), Some("unreachable"));
        }
        let e = ssh(127, "sh: 1: exec: /home/me/.local/bin/jonggrang: not found");
        assert!(matches!(e, Error::Refused(_)));
        assert_eq!(stdio_code(&e), Some("jonggrang_missing"));
        let e = ssh(2, "error: unexpected argument '--operator' found\n\nUsage: jonggrang mcp");
        assert!(matches!(e, Error::VersionMismatch(_)));
        assert_eq!(stdio_code(&e), Some("jonggrang_old"));
        // 0.54: the startup JSON line wins over text matching (even "not found" in its text).
        let err = "jonggrang: operator: project `nope` not found\nhint: run projects_list\n\
                   {\"jonggrang_error\":{\"code\":\"not_found\",\"message\":\"project `nope` not found\",\"hint\":\"run projects_list\"}}";
        let e = classify_exit(TransportKind::Ssh, "ssh h", Some(81), err);
        assert!(matches!(&e, Error::Refused(m) if m == "[startup] not_found: project `nope` not found (hint: run projects_list)"), "{e:?}");
        let v = r#"{"jonggrang_error":{"code":"version","message":"too old","hint":""}}"#;
        assert!(matches!(classify_exit(TransportKind::Local, "local", Some(83), v), Error::VersionMismatch(m) if m == "[startup] version: too old"));
        // No JSON line (0.53): the old matching.
        assert!(startup_reason("jonggrang: not found", Some(127)).is_none());
        let e = classify_exit(TransportKind::Local, "local", Some(1), "boom");
        assert!(matches!(e, Error::Closed(_)));
        assert_eq!(stdio_code(&e), Some("exited"));
        assert!(crate::is_connection_error(&e));
        assert_eq!(stdio_code(&Error::Closed("x".into())), None);
    }

    #[test]
    fn saved_ssh_rows_parse() {
        let rows = parse_saved_ssh(
            r#"[{"id":"p1","label":"box","target":"me@box","session":"main","enabled":true,"selected":false},{"id":"p2","target":""}]"#,
        );
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].label, "box");
        assert!(parse_saved_ssh("not json").is_empty());
    }

    #[test]
    fn tool_errors_keep_codes() {
        let r = json!({"content":[{"type":"text","text":"unknown tool: x"}],"isError":true,"jonggrang":{"code":"unknown_tool"}});
        let e = tool_text("x", &r).unwrap_err();
        assert!(crate::is_unsupported(&e));
        let r = json!({"content":[{"type":"text","text":"no"}],"isError":true,"jonggrang":{"code":"mode"}});
        assert!(matches!(tool_text("x", &r), Err(Error::ModeTooLow(_))));
        let r = json!({"content":[{"type":"text","text":"a"},{"type":"text","text":"b"}]});
        assert_eq!(tool_text("x", &r).unwrap(), "a\nb");
    }
}

#[cfg(test)]
mod install_tests {
    use super::*;

    #[test]
    fn machine_install_json_and_errors() {
        let ok = parse_machine_install(
            true,
            r#"{"target":"me@box","installed":true,"version":"0.53.0","path":"/home/me/.local/bin/jonggrang","was":null,"source":"local","platform":"linux-x86_64"}"#,
            "",
        )
        .unwrap();
        assert!(ok.installed);
        assert_eq!((ok.version.as_deref(), ok.was.as_deref(), ok.source.as_deref()), (Some("0.53.0"), None, Some("local")));
        let e = parse_machine_install(false, r#"{"error":"ssh me@box: Permission denied (publickey)"}"#, "").unwrap_err();
        assert!(matches!(&e, Error::Refused(m) if m == "[install_failed] ssh me@box: Permission denied (publickey)"), "{e:?}");
        let e = parse_machine_install(false, "", "error: unrecognized subcommand 'install'\n\nUsage: jonggrang machine <COMMAND>\n").unwrap_err();
        assert!(matches!(&e, Error::VersionMismatch(m) if m.starts_with("[install_unsupported]")), "{e:?}");
        let e = parse_machine_install(false, "", "boom\n").unwrap_err();
        assert!(matches!(&e, Error::Refused(m) if m == "[install_failed] boom"), "{e:?}");
        let e = parse_machine_install(false, "", "").unwrap_err();
        assert!(matches!(&e, Error::Refused(m) if m == "[install_failed] jonggrang machine install failed"), "{e:?}");
    }
}
