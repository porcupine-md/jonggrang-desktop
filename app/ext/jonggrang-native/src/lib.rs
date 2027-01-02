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
    AgentAddArgs, LayoutApplyArgs, PaneFocusArgs, PaneSplitArgs, PaneZoomArgs,
    ReportArgs, TabCreateArgs, TabFocusArgs, TaskAddArgs, WorkspaceFocusArgs,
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
        s.bridge = Some(open_bridge()?);
    }
    Ok(s.bridge.clone().expect("bridge"))
}

/// Desktop: jonggrang's tunnel dir and `$XDG_CONFIG_HOME/jonggrang-desktop`, shared with the
/// CLI. An Android app sets neither `$XDG_CONFIG_HOME` nor `$HOME`, so there (and on iOS if
/// they are missing) the same layout goes under the NSH app data dir
/// (`filesDir/nsh/<app id>` on Android).
fn open_bridge() -> Result<Bridge, String> {
    const CLIENT: &str = "jonggrang-desktop";
    let has_home = ["XDG_CONFIG_HOME", "HOME"]
        .iter()
        .any(|k| std::env::var_os(k).is_some_and(|v| !v.is_empty()));
    if has_home || !cfg!(any(target_os = "ios", target_os = "android")) {
        return Bridge::open_default(CLIENT).map_err(err);
    }
    let dir = nsh_core::data_dir().ok_or("no app data directory for the device key")?;
    Bridge::open(dir.join("jonggrang").join("tunnel"), dir.join(CLIENT), CLIENT).map_err(err)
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

    /// The saved machines: JSON `[{name,id,ticket,mode,added,expires?,transport,store,lite_fallback,kind,target,session}]`.
    /// `kind` is `iroh`, `lite`, `ssh` or `local`; `target` the ssh target
    /// (else `null`); `session` the candi session an ssh/local machine
    /// targets (`null`: the host's default, `$CANDI_SESSION` else
    /// `default`; always `null` for iroh/lite); `store` `builtin` marks the
    /// unsaved "This computer" entry, listed when a local jonggrang is found.
    pub async fn machines() -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move { to_json(&b.machines().map_err(err)?) }).await
    }

    /// Saves an SSH machine (`user@host[:port]` or a `~/.ssh/config`
    /// alias) reached with `ssh … jonggrang mcp --operator`; `label` names
    /// it; `session` scopes it to that candi session (`--session S`, like
    /// `jonggrang attach --remote <target> -s S`; omitted or blank: the
    /// host's default). JSON machine. Nothing is dialled: connect to see if
    /// it works. Desktop only (`unsupported:` on iOS/Android).
    pub async fn add_ssh_machine(
        target: String,
        label: Option<String>,
        session: Option<String>,
    ) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            to_json(
                &b.add_ssh_machine(&target, label.as_deref(), session.as_deref())
                    .map_err(stdio_err)?,
            )
        })
        .await
    }

    /// Saves "This computer" (the local `jonggrang mcp --operator`), scoped
    /// to candi session `session` when given (omitted or blank: the host's
    /// default); `label` names it (first, so older one-argument callers keep
    /// naming it). JSON machine. Desktop only.
    pub async fn add_local_machine(label: Option<String>, session: Option<String>) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            to_json(
                &b.add_local_machine(label.as_deref(), session.as_deref())
                    .map_err(stdio_err)?,
            )
        })
        .await
    }

    /// Sets the candi session of an ssh/local machine (`null` or blank: the
    /// host's default) and saves it. When the app is connected to that
    /// machine it reconnects, so the operator server runs in the new
    /// session: follow `connState`. JSON machine entry (as in `machines`).
    /// Refused for iroh/lite machines.
    pub async fn set_machine_session(machine: String, session: Option<String>) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            let s = lock();
            let live = match &s.link {
                Some(Link::Conn { conn, .. }) => Some(conn),
                _ => None,
            };
            to_json(
                &b.set_machine_session(&machine, session.as_deref(), live)
                    .map_err(stdio_err)?,
            )
        })
        .await
    }

    /// Moves the live connection to an ssh/local machine into candi session
    /// `session` for this app run only (`null` or blank: the host's
    /// default): nothing is saved, and the next `connect` dials the saved
    /// session again. The app follows the open project's session with this;
    /// `setMachineSession` is for the user's own choice on the Machine page.
    /// JSON machine entry as the connection now dials it.
    pub async fn follow_machine_session(machine: String, session: Option<String>) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move {
            let s = lock();
            let live = match &s.link {
                Some(Link::Conn { conn, .. }) => Some(conn),
                _ => None,
            };
            to_json(
                &b.follow_session(&machine, session.as_deref(), live)
                    .map_err(stdio_err)?,
            )
        })
        .await
    }

    /// The SSH machines saved in jonggrang on this computer (`jonggrang
    /// machine list --json`), to suggest: JSON `[{id,label,target,session,enabled}]`,
    /// `[]` without a local jonggrang. Desktop only.
    pub async fn saved_ssh_machines() -> Result<String, String> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return Err("unsupported: ssh machines are desktop only".into());
        }
        let b = bridge()?;
        on_rt(async move { to_json(&b.saved_ssh_machines().await) }).await
    }

    /// Installs or updates jonggrang on the ssh host `target` with this computer's jonggrang
    /// (`jonggrang machine install <target> --json`, 0.53): JSON `{target, installed, version,
    /// path, was, source, platform}`. Rejects `[jonggrang_missing]` (no local jonggrang),
    /// `[install_unsupported]` (local jonggrang before 0.53) or `[install_failed] <why>`.
    /// Desktop only; can take minutes (a release download).
    pub async fn machine_install(target: String) -> Result<String, String> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return Err("unsupported: ssh machines are desktop only".into());
        }
        let b = bridge()?;
        on_rt(async move { to_json(&b.machine_install(&target).await.map_err(err)?) }).await
    }

    /// Whether a local jonggrang was found (PATH, then ~/.local/bin).
    pub fn local_available() -> bool {
        bridge().map(|b| b.local_jonggrang().is_some()).unwrap_or(false)
    }

    /// The path of the local jonggrang binary (PATH, then ~/.local/bin), or
    /// `null` when none was found.
    pub fn local_jonggrang_path() -> Option<String> {
        bridge()
            .ok()
            .and_then(|b| b.local_jonggrang())
            .map(|p| p.to_string_lossy().into_owned())
    }

    /// Renames a saved machine (any kind). JSON machine.
    pub async fn rename_machine(machine: String, name: String) -> Result<String, String> {
        let b = bridge()?;
        on_rt(async move { to_json(&b.rename(&machine, &name).map_err(err)?) }).await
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

    /// `team_status` of the scoped project (with 0.53's `needs_input.pending`).
    pub async fn team_status() -> Result<String, String> {
        json_call(move |r| async move { r.team_status_json().await }).await
    }

    /// `team_status` of `project` (a name or path), whatever project the calls are scoped to:
    /// the Machines page counts each project's agents before it is opened.
    pub async fn team_status_of(project: String) -> Result<String, String> {
        json_call(move |r| async move { r.with_project(project).team_status_json().await }).await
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

    /// Every pane the connection reaches: JSON `{panes, unreachable?}`. On a
    /// 0.51 host (`agentFeatures().pane_sessions`) every candi session in
    /// scope (`pane_list {all_sessions}`; panes carry `session` and
    /// `qualified_id`, which every pane call takes), else the own session's.
    /// With `workspace`: that workspace of the own session only.
    pub async fn panes(workspace: Option<String>) -> Result<String, String> {
        json_call(move |r| async move {
            match workspace {
                Some(w) => r.pane_list(Some(&w)).await,
                None => r.panes().await,
            }
        })
        .await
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

    /// `agent_prompt`; `wait` seconds for the reply. 0.50 hosts
    /// (`agentFeatures().prompt_queue`): `queue` holds it in the host's queue
    /// (default there: while the agent is working or needs input), `answer`
    /// marks it as the answer to the agent's question. JSON `{delivered, via,
    /// queued, queued_id, position, ...}`. Leave both null for a 0.49 host.
    pub async fn agent_prompt(
        agent: String,
        text: String,
        wait: Option<u64>,
        queue: Option<bool>,
        answer: Option<bool>,
    ) -> Result<String, String> {
        let how = jg_bridge::PromptOptions { queue, answer, wait };
        json_call(move |r| async move { r.agent_prompt_with(&agent, &text, &how).await }).await
    }

    // --- 0.50: agent transcript, prompt queue, interrupt, harnesses ---

    /// What the host offers of the 0.50 agent API (from tools/list): JSON
    /// `{transcript, agent_state, prompt_queue, interrupt, harness_status,
    /// pane_sessions}` (`pane_sessions`: 0.51 cross-session panes),
    /// all false on a 0.49 host (use parseTranscript / detectNeedsInput, the
    /// app's own queue and paneKeys esc then).
    pub async fn agent_features() -> Result<String, String> {
        json_call(move |r| async move { r.features().await }).await
    }

    /// `agent_transcript` (0.50): JSON `{agent, name, harness, supported,
    /// events:[{id, ts, kind: user|assistant|tool_use|tool_result|
    /// permission_request|system, text, truncated, name, input_summary, ok,
    /// summary}], cursor, last_id, more, reset}`. Pass `cursor` back as
    /// `after`; an `agent_transcript` event says when there is more.
    /// `supported: false`: no log for this harness (parse the pane).
    pub async fn agent_transcript(
        agent: String,
        after: Option<String>,
        limit: Option<u64>,
    ) -> Result<String, String> {
        tool_call(move |r| async move { r.agent_transcript(&agent, after.as_deref(), limit).await })
            .await
    }

    /// `agent_prompt_list` (0.50): JSON `{project, prompts:[{id, agent, name,
    /// sender, body, answer, now, interrupt, status, position}]}`.
    pub async fn agent_prompt_list(agent: Option<String>) -> Result<String, String> {
        tool_call(move |r| async move { r.agent_prompt_list(agent.as_deref()).await }).await
    }

    /// `agent_prompt_cancel` (0.50, control).
    pub async fn agent_prompt_cancel(id: u64) -> Result<String, String> {
        tool_call(move |r| async move { r.agent_prompt_cancel(id).await }).await
    }

    /// `agent_prompt_send_now` (0.50, control); `interrupt` presses esc first.
    pub async fn agent_prompt_send_now(id: u64, interrupt: Option<bool>) -> Result<String, String> {
        tool_call(move |r| async move { r.agent_prompt_send_now(id, interrupt.unwrap_or(false)).await })
            .await
    }

    /// `agent_interrupt` (0.50, control): esc in the agent's pane. On a 0.49
    /// host, `pane_keys [esc]` into `pane` when given.
    pub async fn agent_interrupt(agent: String, pane: Option<String>) -> Result<String, String> {
        tool_call(move |r| async move { r.interrupt_agent(&agent, pane.as_deref()).await }).await
    }

    /// `harness_status` (0.50): JSON `{harnesses:[{harness, installed, path,
    /// version, logged_in: true|false|"unknown", how, transcript}]}`.
    pub async fn harness_status() -> Result<String, String> {
        tool_call(move |r| async move { r.harness_status().await }).await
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

    /// `pane_split` (0.51): a new shell beside `pane`, in `cwd`; `direction`
    /// `right` (default) or `down`. A bare pane id means the pane in the open
    /// project's candi session (the project slot is filled). JSON: candi's
    /// reply, `{"type": "pane_info", "pane": {"pane_id": "w1:p2", ...}}` (bare id).
    /// `name` (0.54) titles the new pane; older hosts are not sent it.
    pub async fn pane_split(
        pane: String,
        cwd: Option<String>,
        direction: Option<String>,
        name: Option<String>,
    ) -> Result<String, String> {
        let mut a: PaneSplitArgs = args(compact(json!({"pane": pane, "cwd": cwd, "direction": direction})))?;
        json_call(move |r| async move {
            a.name = r.pane_name_arg(name.as_deref()).await;
            r.run(a).await
        })
        .await
    }

    /// `tab_create`: a new tab with one shell pane in `cwd`. It takes no
    /// project or session: it lands in the operator's own session, so prefer
    /// `pane_split` from a pane of the open project. JSON: candi's reply,
    /// `{"type": "tab_created", "root_pane": {"pane_id", ...}, "tab": {"tab_id", ...}}`.
    /// `name` (0.54) titles the new pane (and the tab, without `label`);
    /// older hosts are not sent it.
    pub async fn tab_create(
        label: Option<String>,
        cwd: Option<String>,
        workspace: Option<String>,
        focus: Option<bool>,
        name: Option<String>,
    ) -> Result<String, String> {
        let mut a: TabCreateArgs =
            args(compact(json!({"label": label, "cwd": cwd, "workspace": workspace, "focus": focus})))?;
        json_call(move |r| async move {
            a.name = r.pane_name_arg(name.as_deref()).await;
            r.run(a).await
        })
        .await
    }

    /// `pane_close`: closes `pane`. Control mode may ask the user to confirm
    /// on the host for a shell pane, except one this connection opened with
    /// `pane_open_shell` (0.53). Errors carry their `[kind]`.
    pub async fn pane_close(pane: String) -> Result<String, String> {
        tool_call(move |r| async move { r.pane_close(&pane).await }).await
    }

    /// `pane_open_shell` (0.53, control): an interactive shell pane in the
    /// scoped project's workspace (a new tab, or a split of `tab`), in `cwd`
    /// (relative to the project root; default the root), with `command`
    /// typed into it. This connection owns it: `pane_write`, `pane_resize`
    /// and `pane_close` need no host confirm. JSON `{pane, qualified_id,
    /// session, tab, cwd, owned}`; pass `qualified_id` to the other pane
    /// calls. A 0.52 host rejects with `unsupported: …`. `name` (0.54)
    /// titles the pane in candi and `pane_list` (`name`, `title`); older
    /// hosts are not sent it.
    pub async fn pane_open_shell(
        cwd: Option<String>,
        command: Option<String>,
        tab: Option<String>,
        name: Option<String>,
    ) -> Result<String, String> {
        tool_call(move |r| async move {
            r.pane_open_shell(cwd.as_deref(), command.as_deref(), tab.as_deref(), name.as_deref()).await
        })
        .await
    }

    /// `pane_write` (0.53, control): `data` to the pane's pty exactly as the
    /// terminal emits it (`\r` is Enter, `\u0003` ctrl+c, escape sequences and
    /// mouse reports as is), in 64 KiB calls. No confirm for an owned pane or
    /// an agent's pane. A 0.52 host rejects with `unsupported: …`.
    /// Sent utf8 to a host >= 0.53.1 (version from `ping`, once per
    /// connection); base64 to 0.53.0, which trims utf8 `data` before checking
    /// it is there, refusing a lone Enter (`\r`) or space (API_GAPS #51).
    pub async fn pane_write(pane: String, data: String) -> Result<String, String> {
        tool_call(move |r| async move { r.pane_write(&pane, &data).await }).await
    }

    /// `pane_resize` (0.53, control): sizes a pane this connection opened
    /// (`pane_open_shell`) to `cols` x `rows`; any other pane is refused
    /// (`[refused]`: it is shared with the host's own UI).
    pub async fn pane_resize(pane: String, cols: u32, rows: u32) -> Result<String, String> {
        tool_call(move |r| async move { r.pane_resize(&pane, cols as u64, rows as u64).await }).await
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

    /// The next events from `cursor` (`null`: from now), only `kinds`
    /// (whole dot segments) when non-empty, waiting up to `timeout` seconds
    /// (default 25). JSON `{cursor, reset, events:[{type, ...}]}`; an empty
    /// `events` without `reset` is a timeout: call again from `cursor`.
    /// A host that pushes events (0.52 stdio, 0.48 iroh/lite) is read from
    /// one live `events/subscribe` feed kept between calls (the cursor may
    /// then be a `push:N` token for it); older hosts are long-polled with
    /// `events_wait`.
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
        json_call(move |r| async move {
            if r.pushes_events() {
                return feeds::next(r, filter, cursor).await;
            }
            r.poll_events(&filter, cursor.as_deref()).await
        })
        .await
    }

    // --- 0.48: pane stream (an event feed: watch, then poll `pane_next`) ---

    /// Starts watching `pane` live (`scrollback` lines of history in the
    /// snapshot). Returns a watch id for `pane_next` / `pane_unwatch`. A host
    /// before 0.48 rejects with an `unsupported:` error: poll `pane_read_ansi`.
    pub async fn pane_watch(pane: String, scrollback: Option<u32>) -> Result<u64, String> {
        with_remote(move |r| async move {
            let w = r.pane_stream(&pane, scrollback).await.map_err(tool_err)?;
            Ok(watches::add(w))
        })
        .await
    }

    /// The next events of a watch (waits up to `timeout_ms`, default 25000,
    /// for the first; then takes what is queued). JSON array of
    /// `{type: snapshot|data|resize|exit|lagged|error|end, ...}`; `[]` is a
    /// timeout. After `exit`, `lagged`, `error` or `end` the watch is gone.
    pub async fn pane_next(id: u64, timeout_ms: Option<u64>) -> Result<String, String> {
        let deadline = Duration::from_millis(timeout_ms.unwrap_or(25_000));
        on_rt(async move { watches::next(id, deadline).await }).await
    }

    /// Stops a watch (unknown ids are ignored).
    pub fn pane_unwatch(id: u64) {
        watches::remove(id);
    }

    /// `pane_read` with paging and ANSI (0.48): `offset` lines back from the
    /// end, `ansi` keeps colours. Plain text.
    pub async fn pane_read_ansi(
        pane: String,
        lines: Option<u64>,
        offset: Option<u64>,
        screen: Option<bool>,
        ansi: Option<bool>,
    ) -> Result<String, String> {
        with_remote(move |r| async move {
            let how = jg_bridge::PaneRead {
                lines,
                offset,
                screen: screen.unwrap_or(false),
                ansi: ansi.unwrap_or(false),
            };
            r.pane_read_with(&pane, &how).await.map_err(tool_err)
        })
        .await
    }

    /// The key names `pane_keys` accepts: JSON `{names, modifiers, aliases:[[alias, name]]}`.
    pub fn key_names() -> String {
        json!({
            "names": jg_bridge::KEY_NAMES,
            "modifiers": jg_bridge::KEY_MODIFIERS,
            "aliases": jg_bridge::KEY_ALIASES.iter().map(|(a, k)| json!([a, k])).collect::<Vec<_>>(),
        })
        .to_string()
    }

    /// Whether `pane_keys` accepts `key` (`ctrl+c`, `f5`, `x`, `Escape`; case-insensitive).
    pub fn is_valid_key(key: String) -> bool {
        jg_bridge::is_valid_key(&key)
    }

    /// `mark_seen`: one pane, a workspace, or `all`; `notifications` too.
    pub async fn mark_seen(
        pane: Option<String>,
        workspace: Option<String>,
        all: Option<bool>,
        notifications: Option<bool>,
    ) -> Result<String, String> {
        tool_call(move |r| async move {
            r.mark_seen(pane.as_deref(), workspace.as_deref(), all.unwrap_or(false), notifications.unwrap_or(false))
                .await
        })
        .await
    }

    // --- 0.48: layout ---

    /// `layout_get`: JSON `{tab, label, focused_pane, zoomed, panes, root, preset}`.
    pub async fn layout_get(tab: String) -> Result<String, String> {
        tool_call(move |r| async move { r.layout_get(&tab).await }).await
    }

    /// `split_resize`: `ratio` (0.1..0.9) or `delta`. JSON: the new layout.
    pub async fn split_resize(pane: String, ratio: Option<f64>, delta: Option<f64>) -> Result<String, String> {
        tool_call(move |r| async move { r.split_resize(&pane, ratio, delta).await }).await
    }

    /// `tab_rename`.
    pub async fn tab_rename(tab: String, label: String) -> Result<String, String> {
        tool_call(move |r| async move { r.tab_rename(&tab, &label).await }).await
    }

    /// `tab_move` to `position` (1 = first).
    pub async fn tab_move(tab: String, position: u64) -> Result<String, String> {
        tool_call(move |r| async move { r.tab_move(&tab, position).await }).await
    }

    // --- 0.48: files and git ---

    /// `files_list`. JSON `FileList`.
    pub async fn files_list(
        path: Option<String>,
        depth: Option<u64>,
        offset: Option<u64>,
        limit: Option<u64>,
        include_hidden: Option<bool>,
    ) -> Result<String, String> {
        tool_call(move |r| async move {
            r.files_list(path.as_deref(), depth, offset, limit, include_hidden.unwrap_or(false)).await
        })
        .await
    }

    /// `grep`. JSON `{pattern, path, matches:[{path,line,text}], truncated}`.
    pub async fn grep(
        pattern: String,
        path: Option<String>,
        fixed: Option<bool>,
        ignore_case: Option<bool>,
        max: Option<u64>,
    ) -> Result<String, String> {
        tool_call(move |r| async move {
            r.grep(&pattern, path.as_deref(), fixed.unwrap_or(false), ignore_case.unwrap_or(false), max).await
        })
        .await
    }

    /// `git_status`. JSON `GitStatus`.
    pub async fn git_status() -> Result<String, String> {
        tool_call(move |r| async move { r.git_status().await }).await
    }

    /// `git_log`. JSON `{offset, commits, next_offset}`.
    pub async fn git_log(n: Option<u64>, offset: Option<u64>, path: Option<String>) -> Result<String, String> {
        tool_call(move |r| async move { r.git_log(n, offset, path.as_deref()).await }).await
    }

    /// `git_branches`. JSON `{current, branches}`.
    pub async fn git_branches(remotes: Option<bool>) -> Result<String, String> {
        tool_call(move |r| async move { r.git_branches(remotes.unwrap_or(false)).await }).await
    }

    /// `git_diff`: `against` is `head` (default), `staged` or `unstaged`. JSON `GitDiff`.
    pub async fn git_diff(
        against: Option<String>,
        path: Option<String>,
        offset: Option<u64>,
        max_bytes: Option<u64>,
    ) -> Result<String, String> {
        let against = match against {
            Some(a) => Some(args::<jg_bridge::api::DiffAgainst>(json!(a))?),
            None => None,
        };
        tool_call(move |r| async move { r.git_diff(against, path.as_deref(), offset, max_bytes).await }).await
    }

    /// `git_stage` (control mode).
    pub async fn git_stage(paths: Vec<String>) -> Result<String, String> {
        tool_call(move |r| async move {
            let p: Vec<&str> = paths.iter().map(String::as_str).collect();
            r.git_stage(&p).await
        })
        .await
    }

    /// `git_unstage` (control mode).
    pub async fn git_unstage(paths: Vec<String>) -> Result<String, String> {
        tool_call(move |r| async move {
            let p: Vec<&str> = paths.iter().map(String::as_str).collect();
            r.git_unstage(&p).await
        })
        .await
    }

    /// `git_commit` (control mode; the host user confirms).
    pub async fn git_commit(message: String) -> Result<String, String> {
        tool_call(move |r| async move { r.git_commit(&message).await }).await
    }

    /// `git_branch_switch` (`create`: a new branch).
    pub async fn git_branch_switch(branch: String, create: Option<bool>) -> Result<String, String> {
        tool_call(move |r| async move { r.git_branch_switch(&branch, create.unwrap_or(false)).await }).await
    }

    // --- 0.48: board, host, sessions ---

    /// `review_list`: JSON `{project, approvals:[{task,title,assignee,commit,lanes}], reviewers}`.
    pub async fn review_list() -> Result<String, String> {
        tool_call(move |r| async move { r.review_list().await }).await
    }

    /// `host_info`: JSON `{host, version, path, os, arch, uptime_secs, mode, device,
    /// paired_devices, harnesses}` (`path`, `harnesses`: 0.50 hosts, else null).
    pub async fn host_info() -> Result<String, String> {
        tool_call(move |r| async move { r.host_info().await }).await
    }

    /// The connection's health check: `ping` on a 0.53 host (cheap), timed;
    /// older hosts are timed with `host_info`. JSON `{rtt_ms,
    /// server_time_ms, version, via}` (`server_time_ms` null and `via`
    /// `host_info` before 0.53).
    pub async fn ping() -> Result<String, String> {
        tool_call(move |r| async move { r.host_ping().await }).await
    }

    /// Host confirms pending now, including those that started before this
    /// app connected (`events_history`): JSON `[{id, tool, why, pane, client,
    /// secs, at_ms}]`. A host before 0.48 rejects with `unsupported: …`.
    pub async fn pending_confirms() -> Result<String, String> {
        tool_call(move |r| async move { r.pending_confirms().await }).await
    }

    /// When each recent task was claimed and finished, and its commit, from
    /// `events_history`: JSON `[{task, claimed_at, claimed_by, done_at,
    /// commit}]` (Unix seconds; commit a short hash). Rejects with
    /// `unsupported: …` before 0.48.
    pub async fn task_ledger() -> Result<String, String> {
        tool_call(move |r| async move { r.task_ledger().await }).await
    }

    /// `gate_log` (0.49): the end of a task's newest gate log, JSON `{task,
    /// path, bytes, truncated, text}`. Rejects with `no gate log for task …`
    /// when its gate never ran, `unsupported: …` before 0.49.
    pub async fn gate_log(task: String, max_bytes: Option<u64>) -> Result<String, String> {
        tool_call(move |r| async move { r.gate_log(&task, max_bytes).await }).await
    }

    /// `lease_requests` (0.52): JSON `{project, requests:[{id, task, glob,
    /// holder, requester, reason, at, ...}]}` (the host's fields, oldest
    /// first). Rejects with `unsupported: …` before 0.52.
    pub async fn lease_requests() -> Result<String, String> {
        tool_call(move |r| async move { r.lease_requests().await }).await
    }

    /// `lease_release` (0.52): releases `task`'s lease on `glob` for its
    /// holder. Files the task touched are refused unless `commit` (which
    /// commits them and asks a host confirm). JSON: the host's reply.
    pub async fn lease_release(task: String, glob: String, commit: Option<bool>) -> Result<String, String> {
        tool_call(move |r| async move { r.lease_release(&task, &glob, commit.unwrap_or(false)).await }).await
    }

    /// `lease_keep` (0.52): declines lease request `request_id` and tells
    /// the requester `reason`. JSON: the host's reply.
    pub async fn lease_keep(request_id: u64, reason: String) -> Result<String, String> {
        tool_call(move |r| async move { r.lease_keep(request_id, &reason).await }).await
    }

    /// Parses a pane's screen text (`paneRead(pane, null, true)`) for an
    /// agent waiting on the user (`harness`: `claude`, `pi`, ...). JSON
    /// `null`, or `{kind: permission|question|yes_no, title, question,
    /// command, reason, options:[{key, label, selected}], raw_box}`; answer
    /// with `paneKeys(pane, [key])`. Pure, no host call.
    pub fn detect_needs_input(screen: String, harness: String) -> String {
        json!(jg_bridge::detect_needs_input(&screen, &harness)).to_string()
    }

    /// Parses a pane's scrollback (`paneRead(pane, lines)`) into transcript
    /// items: JSON `[{type: user|assistant|tool|activity|status|raw, ...}]`
    /// (tool: `name, target, output, lines, added, removed, exit_code, ok,
    /// elapsed`; status: `text, model, tokens, context, elapsed, working`).
    /// Pure, no host call.
    pub fn parse_transcript(scrollback: String, harness: String) -> String {
        json!(jg_bridge::parse_transcript(&scrollback, &harness)).to_string()
    }

    /// `session_create`.
    pub async fn session_create(name: String) -> Result<String, String> {
        tool_call(move |r| async move { r.session_create(&name).await }).await
    }

    /// `session_rename`.
    pub async fn session_rename(session: String, name: String) -> Result<String, String> {
        tool_call(move |r| async move { r.session_rename(&session, &name).await }).await
    }

    /// `session_kill` (`delete`: its saved state too).
    pub async fn session_kill(session: String, delete_state: Option<bool>) -> Result<String, String> {
        tool_call(move |r| async move { r.session_kill(&session, delete_state.unwrap_or(false)).await }).await
    }

    /// The tools the host lists for this device: JSON array of names.
    pub async fn tool_names() -> Result<String, String> {
        json_call(move |r| async move { r.tool_names().await }).await
    }

    /// What the host granted at `initialize` (0.48): JSON `{mode, session,
    /// projects, sessions, ...}`, or `null` (older host, or not online).
    pub fn grant() -> String {
        remote()
            .ok()
            .and_then(|r| r.transport().grant())
            .and_then(|g| serde_json::to_value(g).ok())
            .unwrap_or(Value::Null)
            .to_string()
    }

    // --- 0.48: pairing with progress and cancel ---

    /// Starts a pairing. `how` is JSON: `{uri, name?}`, `{ticket, code,
    /// name?}` or `{addr, host_id, code, name?}`. Returns a pairing id for
    /// `pair_poll` / `pair_cancel`.
    pub fn pair_begin(how: String) -> Result<u64, String> {
        let v: Value = serde_json::from_str(&how).map_err(|e| format!("invalid pairing: {e}"))?;
        let b = bridge()?;
        pairings::begin(b, v)
    }

    /// The pairing's steps after the first `seen`, waiting up to `timeout_ms`
    /// (default 25000) for a new one. JSON `{steps:[{step, reason?}], done,
    /// machine?, error?, cancelled}`; once `done` the id is gone.
    pub async fn pair_poll(id: u64, seen: Option<u32>, timeout_ms: Option<u64>) -> Result<String, String> {
        let deadline = Duration::from_millis(timeout_ms.unwrap_or(25_000));
        on_rt(async move { pairings::poll(id, seen.unwrap_or(0) as usize, deadline).await }).await
    }

    /// Cancels a pairing (it ends with `cancelled: true`).
    pub fn pair_cancel(id: u64) {
        pairings::cancel(id);
    }
}

/// A tool error. A host before 0.48 gives `unsupported: …` so the UI can
/// hide the feature. Any other error keeps its machine code as
/// `[kind] tool: message` (ui/errors.ts `parseError` reads it), except an
/// [`jg_bridge::Error::Tool`] from a host that sent no code: plain message.
fn tool_err(e: jg_bridge::Error) -> String {
    if jg_bridge::is_unsupported(&e) {
        return format!("unsupported: {e}");
    }
    match &e {
        jg_bridge::Error::Tool { code: None, detail: None, .. } => e.to_string(),
        _ => format!("[{}] {e}", error_kind(&e)),
    }
}

/// The app's error kinds (ui/errors.ts `ERROR_CODES`): the host's finer codes.
const APP_KINDS: &[&str] = &[
    "unknown_tool", "mode", "confirm_denied", "confirm_timeout", "confirm_nobody",
    "project_not_found", "project_ambiguous", "no_board", "out_of_scope", "refused",
    "bad_argument", "not_found", "rate_limited", "not_running", "conflict", "failed",
];

/// The app's kind of `e`, from its structured codes, never its text. 0.53
/// hosts send the stable `data.code` plus the finer `detail`
/// (`project_ambiguous` under `invalid_args`): the finer one is the app's
/// kind when it knows it. Otherwise the stable code, mapped onto the app's
/// set. `conflict` wins over its detail: the host derives it from a coarse
/// `failed`/`refused`/`not_found`/`bad_argument` (jg-mcp `host_code`), so the
/// stable code is the finer one there. 0.52 hosts send only `jonggrang.code`
/// (never `conflict`; their `not_running` now passes through too, which the
/// UI reads as it reads the "not running" text).
fn error_kind(e: &jg_bridge::Error) -> &str {
    if e.code() == "conflict" {
        return "conflict";
    }
    if let jg_bridge::Error::Tool { detail: Some(d), .. } = e {
        if APP_KINDS.contains(&d.as_str()) {
            return d;
        }
    }
    match e.code() {
        "invalid_args" => "bad_argument",
        "busy" => "rate_limited",
        "internal" => "failed",
        c => c,
    }
}

/// An ssh/local machine error: `unsupported: …` on iOS/Android, else the
/// text (it starts with its `[code]`, e.g. `[ssh_auth]`, when it has one).
fn stdio_err(e: jg_bridge::Error) -> String {
    match jg_bridge::stdio_code(&e) {
        Some("unsupported") => format!("unsupported: {e}"),
        _ => e.to_string(),
    }
}

/// [`json_call`] with [`tool_err`] errors (the 0.48 tools).
async fn tool_call<T, F, Fut>(f: F) -> Result<String, String>
where
    T: Serialize + Send + 'static,
    F: FnOnce(Remote) -> Fut + Send + 'static,
    Fut: Future<Output = jg_bridge::Result<T>> + Send + 'static,
{
    with_remote(move |r| async move { to_json(&f(r).await.map_err(tool_err)?) }).await
}

/// The one live push feed behind `next_events` (0.52 stdio, iroh/lite):
/// kept while the caller passes back the cursor it was last given, else
/// replaced by a new subscription from the caller's cursor.
mod feeds {
    use std::sync::{Arc, OnceLock};
    use std::time::Duration;

    use jg_bridge::{Error, EventBatch, EventFilter, Remote, Result, Subscription};

    /// The prefix of a cursor that names the live feed, not a host cursor
    /// (given when the host has told no cursor yet).
    const TOKEN: &str = "push:";

    struct Feed {
        transport: usize,
        project: Option<String>,
        kinds: Vec<String>,
        sub: Subscription,
        /// The cursor last returned to the caller.
        given: String,
        n: u64,
    }

    fn slot() -> &'static tokio::sync::Mutex<Option<Feed>> {
        static S: OnceLock<tokio::sync::Mutex<Option<Feed>>> = OnceLock::new();
        S.get_or_init(|| tokio::sync::Mutex::new(None))
    }

    pub async fn next(r: Remote, filter: EventFilter, cursor: Option<String>) -> Result<EventBatch> {
        let wait = Duration::from_secs(filter.timeout.unwrap_or(25));
        let transport = Arc::as_ptr(r.transport()) as *const () as usize;
        let mut g = slot().lock().await;
        let same = g.as_ref().is_some_and(|f| {
            f.transport == transport
                && f.project.as_deref() == r.project()
                && f.kinds == filter.kinds
                && cursor.as_deref() == Some(f.given.as_str())
        });
        // A token for a feed that is gone (reconnect, another project):
        // start from now and say events may have been missed.
        let mut reset = false;
        if !same {
            let n = g.as_ref().map_or(0, |f| f.n) + 1;
            let from = match cursor {
                Some(c) if c.starts_with(TOKEN) => {
                    reset = true;
                    None
                }
                c => c,
            };
            let given = from.clone().unwrap_or_else(|| format!("{TOKEN}{n}"));
            let sub = r.subscribe(EventFilter { timeout: None, ..filter.clone() }, from);
            *g = Some(Feed {
                transport,
                project: r.project().map(str::to_owned),
                kinds: filter.kinds.clone(),
                sub,
                given,
                n,
            });
        }
        let f = g.as_mut().expect("feed");
        let mut out = EventBatch { cursor: f.given.clone(), reset, events: Vec::new() };
        let first = match tokio::time::timeout(wait, f.sub.next()).await {
            Err(_) => return Ok(out),
            Ok(b) => b,
        };
        let mut item = first;
        loop {
            match item {
                None | Some(Err(_)) => {
                    let e = match item {
                        Some(Err(e)) => e,
                        _ => Error::Closed("event feed ended".into()),
                    };
                    *g = None;
                    return Err(e);
                }
                Some(Ok(b)) => {
                    if b.reset {
                        out.reset = true;
                        out.events.clear();
                    }
                    out.events.extend(b.events);
                    if !b.cursor.is_empty() {
                        out.cursor = b.cursor;
                    }
                }
            }
            // Take what is already queued, without waiting.
            match tokio::time::timeout(Duration::ZERO, f.sub.next()).await {
                Ok(next) => item = next,
                Err(_) => break,
            }
        }
        f.given = out.cursor.clone();
        Ok(out)
    }
}

/// Live pane watches by id.
mod watches {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::Duration;

    use jg_bridge::{PaneEvent, PaneWatch};
    use serde_json::{Value, json};

    struct W {
        watch: PaneWatch,
        /// Bytes of a UTF-8 character split across chunks.
        carry: Vec<u8>,
    }

    type Slot = Arc<tokio::sync::Mutex<W>>;

    fn all() -> &'static Mutex<(u64, HashMap<u64, Slot>)> {
        static M: OnceLock<Mutex<(u64, HashMap<u64, Slot>)>> = OnceLock::new();
        M.get_or_init(|| Mutex::new((0, HashMap::new())))
    }

    pub fn add(watch: PaneWatch) -> u64 {
        let mut g = all().lock().unwrap_or_else(|p| p.into_inner());
        g.0 += 1;
        let id = g.0;
        g.1.insert(id, Arc::new(tokio::sync::Mutex::new(W { watch, carry: Vec::new() })));
        id
    }

    pub fn remove(id: u64) {
        all().lock().unwrap_or_else(|p| p.into_inner()).1.remove(&id);
    }

    fn get(id: u64) -> Option<Slot> {
        all().lock().unwrap_or_else(|p| p.into_inner()).1.get(&id).cloned()
    }

    /// Decodes `bytes` after `carry`, keeping an incomplete trailing character.
    pub fn utf8(carry: &mut Vec<u8>, bytes: &[u8]) -> String {
        carry.extend_from_slice(bytes);
        let cut = match std::str::from_utf8(carry) {
            Ok(_) => carry.len(),
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            Err(_) => carry.len(),
        };
        let rest = carry.split_off(cut);
        let text = String::from_utf8_lossy(carry).into_owned();
        *carry = rest;
        text
    }

    /// One event as JSON; `true` when it ends the watch.
    pub fn encode(e: Result<PaneEvent, jg_bridge::Error>, carry: &mut Vec<u8>) -> (Value, bool) {
        match e {
            Ok(PaneEvent::Snapshot(s)) => {
                let mut v = serde_json::to_value(&s).unwrap_or_else(|_| json!({}));
                if let Value::Object(m) = &mut v {
                    m.insert("type".into(), json!("snapshot"));
                }
                (v, false)
            }
            Ok(PaneEvent::Data(b)) => (json!({"type": "data", "text": utf8(carry, &b)}), false),
            Ok(PaneEvent::Resize { cols, rows }) => (json!({"type": "resize", "cols": cols, "rows": rows}), false),
            Ok(PaneEvent::Exit) => (json!({"type": "exit"}), true),
            Ok(PaneEvent::Lagged) => (json!({"type": "lagged"}), true),
            #[allow(unreachable_patterns)]
            Ok(_) => (json!({"type": "unknown"}), false),
            Err(e) => (json!({"type": "error", "message": super::tool_err(e)}), true),
        }
    }

    pub async fn next(id: u64, deadline: Duration) -> Result<String, String> {
        let Some(slot) = get(id) else {
            return Ok(json!([{"type": "end"}]).to_string());
        };
        let mut w = slot.lock().await;
        let W { watch, carry } = &mut *w;
        let mut out = Vec::new();
        let mut ended;
        match tokio::time::timeout(deadline, watch.next()).await {
            Err(_) => return Ok("[]".into()),
            Ok(None) => {
                out.push(json!({"type": "end"}));
                ended = true;
            }
            Ok(Some(e)) => {
                let (v, end) = encode(e, carry);
                out.push(v);
                ended = end;
            }
        }
        // Take what is already queued, without waiting.
        while !ended && out.len() < 256 {
            match tokio::time::timeout(Duration::ZERO, watch.next()).await {
                Ok(Some(e)) => {
                    let (v, end) = encode(e, carry);
                    out.push(v);
                    ended = end;
                }
                Ok(None) => {
                    out.push(json!({"type": "end"}));
                    ended = true;
                }
                Err(_) => break,
            }
        }
        drop(w);
        if ended {
            remove(id);
        }
        Ok(Value::Array(out).to_string())
    }
}

/// Pairings in progress by id.
mod pairings {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::Duration;

    use jg_bridge::{Bridge, PairCancel, PairStep};
    use serde_json::{Value, json};

    #[derive(Default)]
    struct P {
        steps: Vec<Value>,
        result: Option<Result<Value, String>>,
        cancel: PairCancel,
        cancelled: bool,
    }

    struct Entry {
        p: Mutex<P>,
        notify: tokio::sync::Notify,
    }

    fn all() -> &'static Mutex<(u64, HashMap<u64, Arc<Entry>>)> {
        static M: OnceLock<Mutex<(u64, HashMap<u64, Arc<Entry>>)>> = OnceLock::new();
        M.get_or_init(|| Mutex::new((0, HashMap::new())))
    }

    fn get(id: u64) -> Option<Arc<Entry>> {
        all().lock().unwrap_or_else(|p| p.into_inner()).1.get(&id).cloned()
    }

    fn s(v: &Value, k: &str) -> Option<String> {
        v.get(k).and_then(Value::as_str).map(str::to_owned)
    }

    pub fn begin(b: Bridge, how: Value) -> Result<u64, String> {
        let name = s(&how, "name");
        enum How {
            Uri(String),
            Ticket(String, String),
            Lite(String, String, String),
        }
        let h = if let Some(u) = s(&how, "uri") {
            How::Uri(u)
        } else if let (Some(t), Some(c)) = (s(&how, "ticket"), s(&how, "code")) {
            How::Ticket(t, c)
        } else if let (Some(a), Some(h), Some(c)) = (s(&how, "addr"), s(&how, "host_id"), s(&how, "code")) {
            How::Lite(a, h, c)
        } else {
            return Err("invalid pairing: give {uri}, {ticket, code} or {addr, host_id, code}".into());
        };
        let entry = Arc::new(Entry { p: Mutex::new(P::default()), notify: tokio::sync::Notify::new() });
        let id = {
            let mut g = all().lock().unwrap_or_else(|p| p.into_inner());
            g.0 += 1;
            let id = g.0;
            g.1.insert(id, entry.clone());
            id
        };
        let cancel = entry.p.lock().unwrap().cancel.clone();
        super::rt().spawn(async move {
            let e2 = entry.clone();
            let progress = move |st: PairStep| {
                let v = serde_json::to_value(&st).unwrap_or(Value::Null);
                e2.p.lock().unwrap_or_else(|p| p.into_inner()).steps.push(v);
                e2.notify.notify_waiters();
            };
            let dev = super::device_name();
            let r = match &h {
                How::Uri(u) => b.pair_uri_with(u, &dev, name.as_deref(), &progress, &cancel).await,
                How::Ticket(t, c) => b.pair_ticket_with(t, c, &dev, name.as_deref(), &progress, &cancel).await,
                How::Lite(a, hid, c) => {
                    b.pair_lite_with(a, hid, c, &dev, name.as_deref(), &progress, &cancel).await
                }
            };
            let mut p = entry.p.lock().unwrap_or_else(|p| p.into_inner());
            p.result = Some(r.map(|m| serde_json::to_value(&m).unwrap_or(Value::Null)).map_err(|e| e.to_string()));
            drop(p);
            entry.notify.notify_waiters();
        });
        Ok(id)
    }

    fn view(p: &P, seen: usize) -> Value {
        let steps: Vec<Value> = p.steps.iter().skip(seen).cloned().collect();
        let mut v = json!({"steps": steps, "done": p.result.is_some(), "cancelled": p.cancelled});
        match &p.result {
            Some(Ok(m)) => v["machine"] = m.clone(),
            Some(Err(e)) => v["error"] = json!(e),
            None => {}
        }
        v
    }

    pub async fn poll(id: u64, seen: usize, deadline: Duration) -> Result<String, String> {
        let Some(e) = get(id) else {
            return Err(format!("no pairing {id}"));
        };
        let end = tokio::time::Instant::now() + deadline;
        loop {
            let notified = e.notify.notified();
            {
                let p = e.p.lock().unwrap_or_else(|p| p.into_inner());
                if p.result.is_some() || p.steps.len() > seen {
                    let v = view(&p, seen);
                    if p.result.is_some() {
                        all().lock().unwrap_or_else(|p| p.into_inner()).1.remove(&id);
                    }
                    return Ok(v.to_string());
                }
            }
            if tokio::time::timeout_at(end, notified).await.is_err() {
                let p = e.p.lock().unwrap_or_else(|p| p.into_inner());
                return Ok(view(&p, seen).to_string());
            }
        }
    }

    pub fn cancel(id: u64) {
        if let Some(e) = get(id) {
            let mut p = e.p.lock().unwrap_or_else(|p| p.into_inner());
            p.cancelled = true;
            p.cancel.cancel();
        }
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

    use super::{Core, Jg, rt, set_conn, set_fixed, tool_err};

    #[test]
    fn tool_err_keeps_the_host_code() {
        let tool = |code: Option<&str>| jg_bridge::Error::Tool {
            tool: "git_commit".into(),
            message: "denied by the user".into(),
            code: code.map(Into::into),
            detail: None,
        };
        assert_eq!(
            tool_err(tool(Some("confirm_denied"))),
            "[confirm_denied] git_commit: denied by the user"
        );
        assert_eq!(tool_err(tool(None)), "git_commit: denied by the user");
        assert_eq!(
            tool_err(tool(Some("unknown_tool"))),
            "unsupported: git_commit: denied by the user"
        );
        assert_eq!(
            tool_err(jg_bridge::Error::ModeTooLow("read-only".into())),
            "[mode] mode too low: read-only"
        );
    }

    #[test]
    fn tool_err_maps_0_53_codes_to_the_app_kinds() {
        let e = |code: &str, detail: Option<&str>| jg_bridge::Error::Tool {
            tool: "team_status".into(),
            message: "pass project: a or b".into(),
            code: Some(code.into()),
            detail: detail.map(Into::into),
        };
        // The finer detail is the app's kind.
        assert_eq!(tool_err(e("invalid_args", Some("project_ambiguous"))), "[project_ambiguous] team_status: pass project: a or b");
        assert_eq!(tool_err(e("not_found", Some("project_not_found"))), "[project_not_found] team_status: pass project: a or b");
        // Without one, the stable code mapped onto the app's set.
        assert_eq!(tool_err(e("confirm_nobody", None)), "[confirm_nobody] team_status: pass project: a or b");
        assert_eq!(tool_err(e("invalid_args", None)), "[bad_argument] team_status: pass project: a or b");
        assert_eq!(tool_err(e("busy", None)), "[rate_limited] team_status: pass project: a or b");
        // not_running and conflict are app kinds of their own; conflict wins
        // over the coarse detail the host derived it from.
        assert_eq!(tool_err(e("not_running", Some("not_running"))), "[not_running] team_status: pass project: a or b");
        assert_eq!(tool_err(e("not_running", None)), "[not_running] team_status: pass project: a or b");
        assert_eq!(tool_err(e("conflict", Some("failed"))), "[conflict] team_status: pass project: a or b");
        assert_eq!(tool_err(e("conflict", Some("refused"))), "[conflict] team_status: pass project: a or b");
        assert_eq!(tool_err(e("conflict", None)), "[conflict] team_status: pass project: a or b");
        assert_eq!(tool_err(e("internal", Some("failed"))), "[failed] team_status: pass project: a or b");
        assert_eq!(tool_err(e("internal", None)), "[failed] team_status: pass project: a or b");
        // unknown_tool (0.53: not_found + detail) and unsupported hide the feature.
        assert!(tool_err(e("not_found", Some("unknown_tool"))).starts_with("unsupported: "));
        assert!(tool_err(e("unsupported", Some("unsupported"))).starts_with("unsupported: "));
        // A JSON-RPC error with data.code.
        let rpc = jg_bridge::Error::Rpc { code: -32602, message: "bad".into(), host_code: Some("invalid_args".into()) };
        assert_eq!(tool_err(rpc), "[bad_argument] JSON-RPC error -32602: bad");
    }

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
        mock.reply_json(
            "team_status",
            json!({"project": "/q", "tasks": [], "agents": [{"id": "a1", "name": "lead", "pane": "ign/w1:p1"}]}),
        );
        block(Jg::team_status_of("other".into())).unwrap();
        assert_eq!(mock.calls_of("team_status")[1]["project"], "other");

        // A message to an agent names the open project (else project_ambiguous on a host with
        // several), and follows a project switch.
        mock.reply_json("agent_prompt", json!({"agent": "lead", "delivered": true}));
        block(Jg::agent_prompt("lead".into(), "hi".into(), None, None, None)).unwrap();
        Jg::set_project(Some("jg-uji".into()));
        block(Jg::agent_prompt("lead".into(), "again".into(), None, Some(true), None)).unwrap();
        let sent = mock.calls_of("agent_prompt");
        assert_eq!((sent[0]["project"].as_str(), sent[0]["text"].as_str()), (Some("app"), Some("hi")));
        assert_eq!(sent[1]["project"], "jg-uji");
        assert!(sent[0].get("queue").is_none());
        assert_eq!(sent[1]["queue"], true);
        Jg::set_project(Some("app".into()));

        // 0.53 pane_write: utf8 to a 0.53.1 host (a lone Enter is kept), base64 to 0.53.0
        // (API_GAPS #51); the version comes from one ping per connection.
        for (version, enc, data) in [("0.53.1", "utf8", "\r".to_owned()), ("0.53.0", "base64", jg_bridge::base64(b"\r"))] {
            let m = MockTransport::new();
            m.reply_json("ping", json!({"server_time_ms": 1, "version": version})).reply("pane_write", "(ok)");
            set_fixed(Remote::new(Arc::new(m.clone())));
            block(Jg::pane_write("s/w1:p7".into(), "\r".into())).unwrap();
            block(Jg::pane_write("s/w1:p7".into(), "\r".into())).unwrap();
            let w = m.calls_of("pane_write");
            assert_eq!((w[1]["encoding"].as_str(), w[1]["data"].as_str()), (Some(enc), Some(data.as_str())), "{version}");
            assert_eq!(w[0], w[1]);
            assert_eq!(m.calls_of("ping").len(), 1, "{version}");
        }

        // 0.54 pane names (API_GAPS #45): New shell's "shell N" reaches pane_open_shell,
        // pane_split and tab_create on a 0.54 host; a 0.53 host is never sent `name`.
        for (version, named) in [("0.54.0", true), ("0.53.1", false)] {
            let m = MockTransport::new();
            m.reply_json("ping", json!({"server_time_ms": 1, "version": version}))
                .reply_json("pane_open_shell", json!({"pane": "w1:p4", "qualified_id": "s/w1:p4", "session": "s", "tab": "w1:t2", "cwd": "/p", "owned": true}))
                .reply_json("pane_split", json!({"type": "pane_info", "pane": {"pane_id": "w1:p5"}}))
                .reply_json("tab_create", json!({"type": "tab_created", "root_pane": {"pane_id": "w1:p6"}}));
            set_fixed(Remote::new(Arc::new(m.clone())));
            block(Jg::pane_open_shell(None, None, None, Some("shell 2".into()))).unwrap();
            block(Jg::pane_split("w1:p1".into(), None, Some("down".into()), Some("shell 3".into()))).unwrap();
            block(Jg::tab_create(Some("shell".into()), None, None, None, Some("shell 4".into()))).unwrap();
            let want = |n: &str| named.then(|| Value::from(n));
            assert_eq!(m.calls_of("pane_open_shell")[0].get("name").cloned(), want("shell 2"), "{version}");
            assert_eq!(m.calls_of("pane_split")[0].get("name").cloned(), want("shell 3"), "{version}");
            assert_eq!(m.calls_of("tab_create")[0].get("name").cloned(), want("shell 4"), "{version}");
            assert_eq!(m.calls_of("ping").len(), 1, "{version}");
        }
        set_fixed(Remote::new(Arc::new(mock.clone())));

        // 0.50 agent tools.
        // 0.51: pane_list's schema has all_sessions.
        mock.set_tool_defs(vec![
            json!({"name": "agent_transcript"}),
            json!({"name": "agent_prompt_list"}),
            json!({"name": "agent_interrupt"}),
            json!({"name": "harness_status"}),
            json!({"name": "pane_list", "inputSchema": {"properties": {"all_sessions": {"type": "boolean"}}}}),
        ]);
        let f: Value = serde_json::from_str(&block(Jg::agent_features()).unwrap()).unwrap();
        assert_eq!(f["transcript"], true);
        assert_eq!(f["interrupt"], true);
        assert_eq!(f["pane_sessions"], true);
        mock.reply_json("pane_list", json!({"panes": [
            {"id": "ign/w1:p1", "session": "ign", "qualified_id": "ign/w1:p1"}
        ]}));
        let panes: Value = serde_json::from_str(&block(Jg::panes(None)).unwrap()).unwrap();
        assert_eq!(panes["panes"][0]["qualified_id"], "ign/w1:p1");
        assert_eq!(mock.calls_of("pane_list")[0], json!({"all_sessions": true}));
        block(Jg::panes(Some("w1".into()))).unwrap();
        assert_eq!(mock.calls_of("pane_list")[1], json!({"workspace": "w1"}));
        mock.reply_json(
            "agent_transcript",
            json!({"agent": "a1", "supported": true, "cursor": "9.0",
                   "events": [{"id": "9.0", "kind": "assistant", "text": "ok"}]}),
        );
        let page: Value =
            serde_json::from_str(&block(Jg::agent_transcript("lead".into(), Some("8.0".into()), None)).unwrap())
                .unwrap();
        assert_eq!(page["events"][0]["kind"], "assistant");
        assert_eq!(mock.calls_of("agent_transcript")[0]["after"], "8.0");
        assert_eq!(mock.calls_of("agent_transcript")[0]["project"], "app");
        // 0.51 (pane_sessions): interrupt is esc into the agent's pane from the project's board.
        // (The last queued team_status reply, "/q", repeats: its lead has a pane.)
        mock.reply("pane_keys", "(ok)");
        block(Jg::agent_interrupt("lead".into(), None)).unwrap();
        assert_eq!(mock.calls_of("pane_keys").last().unwrap()["keys"], json!(["esc"]));
        mock.reply_json("harness_status", json!({"harnesses": [{"harness": "pi", "logged_in": "unknown"}]}));
        let hs: Value = serde_json::from_str(&block(Jg::harness_status()).unwrap()).unwrap();
        assert_eq!(hs["harnesses"][0]["logged_in"], "unknown");
        assert!(mock.calls_of("harness_status")[0].get("project").is_none());

        assert_eq!(block(Jg::pane_read("w1:p1".into(), Some(50), None)).unwrap(), "hello");

        block(Jg::pane_zoom("w1:p1".into(), Some("on".into()))).unwrap();
        assert_eq!(mock.calls_of("pane_zoom")[0]["mode"], "on");
        assert!(block(Jg::pane_zoom("w1:p1".into(), Some("sideways".into()))).is_err());

        // New shell: pane_split names the open project; tab_create takes none; pane_close.
        // Replies as the host sends them (candi's, jg-runtime fixtures pane_split/tab_create.json).
        mock.reply_json(
            "pane_split",
            json!({"type": "pane_info", "pane": {"pane_id": "w1:p9", "tab_id": "w1:t1", "workspace_id": "w1", "cwd": "/p"}}),
        )
        .reply_json(
            "tab_create",
            json!({"type": "tab_created",
                   "root_pane": {"pane_id": "w1:p10", "tab_id": "w1:t3", "workspace_id": "w1", "cwd": "/p"},
                   "tab": {"tab_id": "w1:t3", "workspace_id": "w1", "label": "shell", "pane_count": 1}}),
        )
        .reply_json("pane_close", json!({"closed": "w1:p9"}));
        let sp: Value =
            serde_json::from_str(&block(Jg::pane_split("w1:p1".into(), Some("/p".into()), None, None)).unwrap()).unwrap();
        assert_eq!(sp["pane"]["pane_id"], "w1:p9");
        assert_eq!(mock.calls_of("pane_split")[0], json!({"pane": "w1:p1", "cwd": "/p", "project": "app"}));
        assert!(block(Jg::pane_split("w1:p1".into(), None, Some("diagonal".into()), None)).is_err());
        let tc: Value = serde_json::from_str(
            &block(Jg::tab_create(Some("shell".into()), Some("/p".into()), None, Some(true), None)).unwrap(),
        )
        .unwrap();
        assert_eq!(tc["root_pane"]["pane_id"], "w1:p10");
        // 0.53: tab_create resolves the project's session (older hosts ignore it).
        assert_eq!(mock.calls_of("tab_create")[0], json!({"label": "shell", "cwd": "/p", "focus": true, "project": "app"}));
        block(Jg::pane_close("w1:p9".into())).unwrap();
        assert_eq!(mock.calls_of("pane_close")[0], json!({"pane": "w1:p9", "project": "app"}));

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

        // 0.48 tools.
        mock.reply_json(
            "layout_get",
            json!({"tab": "w1:t1", "panes": ["w1:p1", "w1:p2"], "root": {"type": "split",
                   "direction": "right", "ratio": 0.5, "children": [
                   {"type": "pane", "pane": "w1:p1"}, {"type": "pane", "pane": "w1:p2"}]}}),
        )
        .reply_json("git_status", json!({"branch": "main", "ahead": 1, "unstaged": [{"path": "a.rs", "status": "modified"}]}))
        .pane_events("w1:p1", vec![
            Ok(jg_bridge::PaneEvent::Data("h\u{e9}".as_bytes()[..2].to_vec())),
            Ok(jg_bridge::PaneEvent::Data(vec![0xa9, b'!'])),
            Ok(jg_bridge::PaneEvent::Exit),
        ]);
        let l: Value = serde_json::from_str(&block(Jg::layout_get("w1:t1".into())).unwrap()).unwrap();
        assert_eq!(l["root"]["children"][1]["pane"], "w1:p2");
        let g: Value = serde_json::from_str(&block(Jg::git_status()).unwrap()).unwrap();
        assert_eq!(g["unstaged"][0]["path"], "a.rs");
        assert!(block(Jg::git_diff(Some("sideways".into()), None, None, None)).is_err());
        let id = block(Jg::pane_watch("w1:p1".into(), Some(10))).unwrap();
        let mut text = String::new();
        let mut kinds = Vec::new();
        for _ in 0..5 {
            let evs: Value = serde_json::from_str(&block(Jg::pane_next(id, Some(500))).unwrap()).unwrap();
            for e in evs.as_array().unwrap() {
                kinds.push(e["type"].as_str().unwrap().to_owned());
                if let Some(t) = e["text"].as_str() {
                    text.push_str(t);
                }
            }
            if kinds.iter().any(|k| k == "exit") {
                break;
            }
        }
        assert_eq!(text, "h\u{e9}!", "a split UTF-8 character survives");
        assert!(kinds.contains(&"exit".to_owned()));
        let gone: Value = serde_json::from_str(&block(Jg::pane_next(id, Some(10))).unwrap()).unwrap();
        assert_eq!(gone[0]["type"], "end");
        assert!(Jg::is_valid_key("ctrl+c".into()));
        assert!(!Jg::is_valid_key("hyperspace".into()));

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
