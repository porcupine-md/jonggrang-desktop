//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! TSX imports from `jonggrang-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/jonggrang-native.d.ts`.
//!
//! - [`Core`]: the crate version and a smoke-test call.
//! - [`Jg`]: the jonggrang client over `jg-bridge`: machines and pairing,
//!   one reconnecting connection, snapshots, actions and an event long-poll.
//!   Structured values cross the boundary as JSON strings; errors reject the
//!   Promise with the error text.
//!
//! Everything async runs on a tokio runtime this crate owns ([`rt`]): the
//! bridge spawns tokio tasks, and NSH's own executor is not guaranteed to be
//! a tokio one. Each `async fn` spawns its work there and awaits the handle.

use std::future::Future;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use jg_bridge::api::{
    AgentAddArgs, LayoutApplyArgs, PaneFocusArgs, PaneZoomArgs, ReportArgs, TabFocusArgs,
    TaskAddArgs, WorkspaceFocusArgs,
};
use jg_bridge::{Bridge, ConnState, ConnectOptions, Connection, EventFilter, Remote};
use nsh_core::prelude::*;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

/// What the nshm exports to TSX, imported from `jonggrang-native`.
#[native_module("jonggrang-native")]
fn native(registry: &mut Registry) {
    registry.module::<Core>();
    registry.module::<Jg>();
}

/// The native core of the Jonggrang client.
#[module]
pub struct Core;

#[module]
impl Core {
    /// The version of the native core (the crate's).
    pub fn version() -> String {
        env!("CARGO_PKG_VERSION").to_owned()
    }

    /// Greets `name` from a task off the UI thread (a Promise in TSX).
    pub async fn hello(name: String) -> String {
        format!("hello, {name}")
    }
}

// --- runtime and state ---

/// The crate's tokio runtime (two workers), made on first use.
fn rt() -> &'static tokio::runtime::Runtime {
    static RT: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("jg-native")
            .enable_all()
            .build()
            .expect("tokio runtime")
    })
}

/// Runs `f` on [`rt`] and waits for it from any executor.
async fn on_rt<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: Future<Output = Result<T, String>> + Send + 'static,
{
    rt().spawn(f).await.map_err(|e| format!("native task failed: {e}"))?
}

/// The one host the app talks to.
enum Link {
    /// A reconnecting connection to a saved machine.
    Conn { machine: String, conn: Connection },
    /// A fixed remote (tests: a `MockTransport`).
    #[cfg_attr(not(test), allow(dead_code))]
    Fixed(Remote),
}

#[derive(Default)]
struct State {
    bridge: Option<Bridge>,
    link: Option<Link>,
    project: Option<String>,
}

fn state() -> &'static Mutex<State> {
    static S: OnceLock<Mutex<State>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(State::default()))
}

fn lock() -> std::sync::MutexGuard<'static, State> {
    state().lock().unwrap_or_else(|p| p.into_inner())
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn to_json<T: Serialize>(v: &T) -> Result<String, String> {
    serde_json::to_string(v).map_err(err)
}

/// SDK arguments from a JSON object (checks enum values such as presets).
fn args<T: DeserializeOwned>(v: Value) -> Result<T, String> {
    serde_json::from_value(v).map_err(|e| format!("invalid arguments: {e}"))
}

/// Drops `null` fields so optional SDK arguments stay unset.
fn compact(v: Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(m.into_iter().filter(|(_, v)| !v.is_null()).collect()),
        v => v,
    }
}

fn bridge() -> Result<Bridge, String> {
    let mut s = lock();
    if s.bridge.is_none() {
        s.bridge = Some(Bridge::open_default("jonggrang-desktop").map_err(err)?);
    }
    Ok(s.bridge.clone().expect("bridge"))
}

/// The connected host, scoped to the current project.
fn remote() -> Result<Remote, String> {
    let s = lock();
    let r = match &s.link {
        None => return Err("not connected".into()),
        Some(Link::Fixed(r)) => r.clone(),
        Some(Link::Conn { conn, .. }) => conn.remote().ok_or_else(|| match conn.state() {
            ConnState::Offline { reason, .. } => format!("offline: {reason}"),
            st => format!("not online ({})", state_name(&st)),
        })?,
    };
    Ok(match &s.project {
        Some(p) => r.with_project(p.clone()),
        None => r.unscoped(),
    })
}

fn state_name(st: &ConnState) -> String {
    serde_json::to_value(st)
        .ok()
        .and_then(|v| v.get("state").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_default()
}

/// `{machine, state, ...}`: the ConnState fields plus the machine name.
fn conn_json() -> String {
    let s = lock();
    let (machine, st) = match &s.link {
        None => (None, ConnState::Idle),
        Some(Link::Fixed(_)) => (
            Some("mock".to_owned()),
            ConnState::Online {
                transport: jg_bridge::TransportKind::Mock,
                mode: jg_bridge::Mode::Full,
            },
        ),
        Some(Link::Conn { machine, conn }) => (Some(machine.clone()), conn.state()),
    };
    let mut v = serde_json::to_value(&st).unwrap_or_else(|_| json!({"state": "idle"}));
    if let Value::Object(m) = &mut v {
        m.insert("machine".into(), json!(machine));
        m.insert("project".into(), json!(s.project));
    }
    v.to_string()
}

/// Runs `f` against the connected remote on [`rt`].
async fn with_remote<T, F, Fut>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(Remote) -> Fut + Send + 'static,
    Fut: Future<Output = Result<T, String>> + Send + 'static,
{
    let r = remote()?;
    on_rt(async move { f(r).await }).await
}

/// Same, JSON-encoding what the call returns.
async fn json_call<T, F, Fut>(f: F) -> Result<String, String>
where
    T: Serialize + Send + 'static,
    F: FnOnce(Remote) -> Fut + Send + 'static,
    Fut: Future<Output = jg_bridge::Result<T>> + Send + 'static,
{
    with_remote(move |r| async move { to_json(&f(r).await.map_err(err)?) }).await
}

/// Installs a fixed remote (tests).
#[cfg(test)]
fn set_fixed(r: Remote) {
    lock().link = Some(Link::Fixed(r));
}

/// Installs a connection (tests: one over a fake connector).
#[cfg(test)]
fn set_conn(machine: &str, conn: Connection) {
    lock().link = Some(Link::Conn {
        machine: machine.to_owned(),
        conn,
    });
}

// --- the module ---

/// The jonggrang client: machines, the connection, snapshots (JSON strings),
/// actions and events.
#[module]
pub struct Jg;

#[module]
impl Jg {
    /// True when `JG_MOCK=1`: the app runs on its offline mock backend.
    pub fn mock_mode() -> bool {
        std::env::var("JG_MOCK").is_ok_and(|v| v == "1" || v == "true")
    }

    // machines

    /// This device's id (what hosts allowlist).
    pub async fn device_id() -> Result<String, String> {
        let b = bridge()?;
        Ok(b.device_id())
    }

    /// The paired machines: JSON `[{name,id,ticket,mode,added,expires?,transport,store,lite_fallback}]`.
    pub async fn machines() -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move { to_json(&b.machines().map_err(err)?) }).await
    }

    /// Reads a scanned `jonggrang://pair` URI without dialling: JSON `PairOffer`.
    pub fn inspect_uri(uri: String) -> Result<String, String> {
        to_json(&Bridge::inspect_uri(&uri).map_err(err)?)
    }

    /// Pairs by ticket and one-time code; `name` labels the machine. JSON machine.
    pub async fn pair(ticket: String, code: String, name: Option<String>) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            let m = b
                .pair_ticket(&ticket, &code, &device_name(), name.as_deref())
                .await
                .map_err(err)?;
            to_json(&m)
        })
        .await
    }

    /// Pairs from a `jonggrang://pair` URI. JSON machine.
    pub async fn pair_uri(uri: String, name: Option<String>) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            let m = b.pair_uri(&uri, &device_name(), name.as_deref()).await.map_err(err)?;
            to_json(&m)
        })
        .await
    }

    /// Pairs over the lite transport (`addr` is `tcp://…` or `ws://…`). JSON machine.
    pub async fn pair_lite(
        addr: String,
        host_id: String,
        code: String,
        name: Option<String>,
    ) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            let m = b
                .pair_lite(&addr, &host_id, &code, &device_name(), name.as_deref())
                .await
                .map_err(err)?;
            to_json(&m)
        })
        .await
    }

    /// Forgets a saved machine (disconnects first if it is the connected one).
    pub async fn forget(machine: String) -> Result<String, String> {
        let b = bridge()?;
        {
            let mut s = lock();
            if matches!(&s.link, Some(Link::Conn { machine: m, .. }) if *m == machine) {
                s.link = None;
            }
        }
        to_json(&b.forget(&machine).map_err(err)?)
    }

    // connection

    /// Connects to a saved machine (replacing any connection), scoped to
    /// `project` when given. Returns at once; follow `connState`.
    pub async fn connect(machine: String, project: Option<String>) -> Result<(), String> {
        let b = bridge()?;
        let opts = ConnectOptions {
            project: project.clone(),
            ..ConnectOptions::default()
        };
        let conn = {
            let _g = rt().enter();
            b.connection(&machine, opts).map_err(err)?
        };
        let mut s = lock();
        s.project = project;
        s.link = Some(Link::Conn { machine, conn });
        Ok(())
    }

    /// Closes the connection.
    pub fn disconnect() {
        let old = lock().link.take();
        if let Some(Link::Conn { conn, .. }) = &old {
            conn.stop();
        }
    }

    /// Dials again now (also after revoke / not paired, once re-paired).
    pub fn reconnect() {
        if let Some(Link::Conn { conn, .. }) = &lock().link {
            conn.reconnect();
        }
    }

    /// Scopes later calls to `project` (`null`: the host's only project).
    pub fn set_project(project: Option<String>) {
        lock().project = project;
    }

    /// The connection state now: JSON `{state, machine, project, ...ConnState fields}`.
    pub fn conn_state() -> String {
        conn_json()
    }

    /// Waits (up to `timeout_ms`, default 30000) until the state differs from
    /// `last` (a `connState` string), then returns it.
    pub async fn next_conn_state(last: String, timeout_ms: Option<u64>) -> Result<String, String> {
        let rx = match &lock().link {
            Some(Link::Conn { conn, .. }) => Some(conn.watch_state()),
            _ => None,
        };
        let deadline = Duration::from_millis(timeout_ms.unwrap_or(30_000));
        on_rt(async move {
            let now = conn_json();
            if now != last {
                return Ok(now);
            }
            let Some(mut rx) = rx else {
                tokio::time::sleep(deadline.min(Duration::from_millis(1000))).await;
                return Ok(conn_json());
            };
            // The clone inherits the stored receiver's seen version, which is
            // never updated: without this, `changed()` resolves at once on
            // every call after the first state change (a busy loop).
            rx.mark_unchanged();
            let end = tokio::time::Instant::now() + deadline;
            loop {
                match tokio::time::timeout_at(end, rx.changed()).await {
                    Ok(Ok(())) => {
                        rx.mark_unchanged();
                        let now = conn_json();
                        if now != last {
                            return Ok(now);
                        }
                    }
                    // Timed out, or the connection is gone.
                    _ => return Ok(conn_json()),
                }
            }
        })
        .await
    }

    // snapshots

    /// `projects_list`.
    pub async fn projects() -> Result<String, String> {
        json_call(move |r| async move { r.projects_list().await }).await
    }

    /// `session_list`.
    pub async fn sessions() -> Result<String, String> {
        json_call(move |r| async move { r.session_list().await }).await
    }

    /// `team_status` of the scoped project.
    pub async fn team_status() -> Result<String, String> {
        json_call(move |r| async move { r.team_status().await }).await
    }

    /// `task_list`, optionally by status.
    pub async fn tasks(status: Option<String>) -> Result<String, String> {
        json_call(move |r| async move { r.task_list(status.as_deref()).await }).await
    }

    /// `task_get`.
    pub async fn task(id: String) -> Result<String, String> {
        json_call(move |r| async move { r.task_get(&id).await }).await
    }

    /// Tasks awaiting approval.
    pub async fn reviews() -> Result<String, String> {
        json_call(move |r| async move { r.reviews().await }).await
    }

    /// `workspace_list`.
    pub async fn workspaces() -> Result<String, String> {
        json_call(move |r| async move { r.workspace_list().await }).await
    }

    /// `tab_list`, optionally of one workspace.
    pub async fn tabs(workspace: Option<String>) -> Result<String, String> {
        json_call(move |r| async move { r.tab_list(workspace.as_deref()).await }).await
    }

    /// `pane_list`, optionally of one workspace.
    pub async fn panes(workspace: Option<String>) -> Result<String, String> {
        json_call(move |r| async move { r.pane_list(workspace.as_deref()).await }).await
    }

    /// `pane_read`: plain text (not JSON).
    pub async fn pane_read(pane: String, lines: Option<u64>, screen: Option<bool>) -> Result<String, String> {
        with_remote(move |r| async move {
            r.pane_read(&pane, lines, screen.unwrap_or(false)).await.map_err(err)
        })
        .await
    }

    /// `diff`: the working tree's, or one task's (plain text).
    pub async fn diff(task: Option<String>, max_bytes: Option<u64>) -> Result<String, String> {
        with_remote(move |r| async move { r.diff(task.as_deref(), max_bytes).await.map_err(err) }).await
    }

    /// `files_read` (plain text).
    pub async fn files_read(path: String, max_bytes: Option<u64>) -> Result<String, String> {
        with_remote(move |r| async move { r.files_read(&path, max_bytes).await.map_err(err) }).await
    }

    /// `memory_search`.
    pub async fn memory_search(
        query: Option<String>,
        path: Option<String>,
        limit: Option<u64>,
    ) -> Result<String, String> {
        json_call(move |r| async move { r.memory_search(query.as_deref(), path.as_deref(), limit).await })
            .await
    }

    /// `memory_get`.
    pub async fn memory_get(id: String) -> Result<String, String> {
        json_call(move |r| async move { r.memory_get(&id).await }).await
    }

    /// `report`, optionally `since` (seq, RFC 3339 time or duration back).
    pub async fn report(since: Option<String>) -> Result<String, String> {
        json_call(move |r| async move {
            let mut a = ReportArgs::new();
            a.since = since;
            r.run(a).await
        })
        .await
    }

    // actions

    /// `task_add` from a JSON object of its arguments (`{title, goal, paths, ...}`).
    pub async fn task_add(task: String) -> Result<String, String> {
        let a: TaskAddArgs = serde_json::from_str(&task).map_err(|e| format!("invalid task: {e}"))?;
        json_call(move |r| async move { r.task_add(a).await }).await
    }

    /// `task_cancel`.
    pub async fn task_cancel(task: String, reason: String, replaced_by: Option<String>) -> Result<String, String> {
        json_call(move |r| async move { r.task_cancel(&task, &reason, replaced_by.as_deref()).await }).await
    }

    /// `task_retry`.
    pub async fn task_retry(task: String) -> Result<String, String> {
        json_call(move |r| async move { r.task_retry(&task).await }).await
    }

    /// `agent_add` from a JSON object of its arguments (`{role, harness, name, ...}`).
    pub async fn agent_add(agent: String) -> Result<String, String> {
        let a: AgentAddArgs = serde_json::from_str(&agent).map_err(|e| format!("invalid agent: {e}"))?;
        json_call(move |r| async move { r.agent_add(a).await }).await
    }

    /// `agent_stop`.
    pub async fn agent_stop(agent: String) -> Result<String, String> {
        json_call(move |r| async move { r.agent_stop(&agent).await }).await
    }

    /// `agent_restart`.
    pub async fn agent_restart(agent: String) -> Result<String, String> {
        json_call(move |r| async move { r.agent_restart(&agent).await }).await
    }

    /// `agent_prompt`; `wait` seconds for the reply.
    pub async fn agent_prompt(agent: String, text: String, wait: Option<u64>) -> Result<String, String> {
        json_call(move |r| async move { r.agent_prompt(&agent, &text, wait).await }).await
    }

    /// `review_approve`.
    pub async fn review_approve(task: String, note: Option<String>) -> Result<String, String> {
        json_call(move |r| async move { r.review_approve(&task, note.as_deref()).await }).await
    }

    /// `review_reject`.
    pub async fn review_reject(task: String, reason: String) -> Result<String, String> {
        json_call(move |r| async move { r.review_reject(&task, &reason).await }).await
    }

    /// `pane_send`: types `text`, then Enter when `enter`.
    pub async fn pane_send(pane: String, text: String, enter: Option<bool>) -> Result<String, String> {
        json_call(move |r| async move { r.pane_send(&pane, &text, enter.unwrap_or(false)).await }).await
    }

    /// `pane_keys`: named keys (`ctrl+c`, `enter`, `up`, ...).
    pub async fn pane_keys(pane: String, keys: Vec<String>) -> Result<String, String> {
        json_call(move |r| async move {
            let k: Vec<&str> = keys.iter().map(String::as_str).collect();
            r.pane_keys(&pane, &k).await
        })
        .await
    }

    /// `pane_zoom`; `mode` is `toggle` (default), `on` or `off`.
    pub async fn pane_zoom(pane: String, mode: Option<String>) -> Result<String, String> {
        let a: PaneZoomArgs = args(compact(json!({"pane": pane, "mode": mode})))?;
        json_call(move |r| async move { r.run(a).await }).await
    }

    /// `pane_focus`.
    pub async fn pane_focus(pane: String) -> Result<String, String> {
        json_call(move |r| async move { r.run(PaneFocusArgs::new(pane)).await }).await
    }

    /// `tab_focus`.
    pub async fn tab_focus(tab: String) -> Result<String, String> {
        json_call(move |r| async move { r.run(TabFocusArgs::new(tab)).await }).await
    }

    /// `workspace_focus`.
    pub async fn workspace_focus(workspace: String) -> Result<String, String> {
        json_call(move |r| async move { r.run(WorkspaceFocusArgs::new(workspace)).await }).await
    }

    /// `layout_apply`: `tab` is a team tab, `apply` or `reset`; `preset`
    /// `rows|columns|grid|main-top|main-left`; `board` `right|bottom|none`.
    pub async fn layout_apply(tab: String, preset: Option<String>, board: Option<String>) -> Result<String, String> {
        let a: LayoutApplyArgs = args(compact(json!({"tab": tab, "preset": preset, "board": board})))?;
        json_call(move |r| async move { r.run(a).await }).await
    }

    // events

    /// One `events_wait` long-poll from `cursor` (`null`: from now), only
    /// `kinds` (prefixes) when non-empty, waiting up to `timeout` seconds
    /// (default 25). JSON `{cursor, reset, events:[{type, ...}]}`; an empty
    /// `events` without `reset` is a timeout: poll again from `cursor`.
    pub async fn next_events(
        cursor: Option<String>,
        kinds: Option<Vec<String>>,
        timeout: Option<u64>,
    ) -> Result<String, String> {
        let filter = EventFilter {
            kinds: kinds.unwrap_or_default(),
            timeout: Some(timeout.unwrap_or(25).min(60)),
            ..EventFilter::default()
        };
        json_call(move |r| async move { r.poll_events(&filter, cursor.as_deref()).await }).await
    }
}

fn device_name() -> String {
    format!("jonggrang-desktop ({})", std::env::consts::OS)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use std::time::{Duration, Instant};

    use jg_bridge::{
        BoxFut, ConnectOptions, Connected, Connection, Connector, Mode, MockTransport, Remote,
    };
    use serde_json::{Value, json};

    use super::{Core, Jg, rt, set_conn, set_fixed};

    /// Dials a mock transport every time.
    struct Fake;

    impl Connector for Fake {
        fn connect(&self) -> BoxFut<'_, jg_bridge::Result<Connected>> {
            Box::pin(async {
                Ok(Connected {
                    transport: Arc::new(MockTransport::new()),
                    mode: Mode::Full,
                })
            })
        }
    }

    fn block<T>(f: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(f)
    }

    #[test]
    fn version_is_the_crate_version() {
        assert_eq!(Core::version(), env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn inspect_uri_rejects_garbage() {
        assert!(Jg::inspect_uri("nope".into()).is_err());
    }

    /// One test drives the shared state (it is process-global).
    #[test]
    fn calls_go_through_the_bridge_remote() {
        assert!(block(Jg::team_status()).unwrap_err().contains("not connected"));

        let mock = MockTransport::new();
        mock.reply_json(
            "team_status",
            json!({"project": "/p", "tasks": [{"id": "t1", "title": "x", "status": "review"}],
                   "agents": [{"id": "a1", "name": "worker-1", "status": "idle"}]}),
        )
        .reply("pane_read", "hello")
        .reply("pane_zoom", "(ok)")
        .reply_json("events_wait", json!({"cursor": "c2", "reset": true, "events": [
            {"kind": "task.done", "task": "t1", "seq": 3}
        ]}));
        set_fixed(Remote::new(Arc::new(mock.clone())));
        Jg::set_project(Some("app".into()));

        let st: Value = serde_json::from_str(&Jg::conn_state()).unwrap();
        assert_eq!(st["state"], "online");
        assert_eq!(st["machine"], "mock");

        let board: Value = serde_json::from_str(&block(Jg::team_status()).unwrap()).unwrap();
        assert_eq!(board["tasks"][0]["id"], "t1");
        assert_eq!(mock.calls_of("team_status")[0]["project"], "app");

        assert_eq!(block(Jg::pane_read("w1:p1".into(), Some(50), None)).unwrap(), "hello");

        block(Jg::pane_zoom("w1:p1".into(), Some("on".into()))).unwrap();
        assert_eq!(mock.calls_of("pane_zoom")[0]["mode"], "on");
        assert!(block(Jg::pane_zoom("w1:p1".into(), Some("sideways".into()))).is_err());

        let b: Value = serde_json::from_str(
            &block(Jg::next_events(Some("c1".into()), Some(vec!["task".into()]), Some(5))).unwrap(),
        )
        .unwrap();
        assert_eq!(b["cursor"], "c2");
        assert_eq!(b["reset"], true);
        assert_eq!(b["events"][0]["type"], "ledger");
        let call = &mock.calls_of("events_wait")[0];
        assert_eq!(call["cursor"], "c1");
        assert_eq!(call["kinds"], json!(["task"]));

        Jg::disconnect();
        let st: Value = serde_json::from_str(&Jg::conn_state()).unwrap();
        assert_eq!(st["state"], "idle");

        // A real Connection: once online, waiting on the current state blocks
        // until the timeout (the cloned watch receiver must not fire at once).
        let conn = {
            let _g = rt().enter();
            Connection::spawn(
                Arc::new(Fake),
                ConnectOptions {
                    ping_every: None,
                    ..Default::default()
                },
            )
        };
        set_conn("fake", conn);
        let mut st = Jg::conn_state();
        let t0 = Instant::now();
        while !st.contains("\"online\"") {
            assert!(t0.elapsed() < Duration::from_secs(5), "never online: {st}");
            st = block(Jg::next_conn_state(st, Some(1000))).unwrap();
        }
        let t0 = Instant::now();
        let again = block(Jg::next_conn_state(st.clone(), Some(300))).unwrap();
        assert_eq!(again, st);
        assert!(t0.elapsed() >= Duration::from_millis(280), "returned at once: {:?}", t0.elapsed());

        Jg::disconnect();
        let st: Value = serde_json::from_str(&Jg::conn_state()).unwrap();
        assert_eq!(st["state"], "idle");
    }
}
