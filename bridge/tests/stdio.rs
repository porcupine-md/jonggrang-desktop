//! The stdio transport against a fake operator server
//! (`tests/fixtures/fake_operator.py`, also standing in for `ssh`), and
//! the ssh/local machine store. Unix desktop only.
#![cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use jg_bridge::{
    check_session, shell_quote, ssh_remote_command, stdio_code, Backoff, Bridge, ConnState,
    ConnectOptions, Connection, Connector, Error, EventFilter, Mode, Remote, StdioCommand,
    StdioConnector, StdioTransport, Transport, TransportKind, SSH_REMOTE_COMMAND,
};
use serde_json::json;

fn fake() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py")
}

/// The fake run as a local operator server, with `words` as its arguments.
fn local(words: &[&str]) -> StdioCommand {
    StdioCommand {
        program: fake(),
        args: words.iter().map(|s| s.to_string()).collect(),
        kind: TransportKind::Local,
        target: String::new(),
    }
}

/// The fake run as `ssh` to `target`.
fn ssh(target: &str) -> StdioCommand {
    StdioCommand::ssh(target, Some(&fake())).unwrap()
}

async fn open(cmd: StdioCommand) -> jg_bridge::Result<StdioTransport> {
    StdioTransport::open(cmd, "stdio-test").await
}

#[tokio::test]
async fn handshake_grant_tools_ping_and_calls() {
    let t = open(local(&["mcp", "--operator"])).await.unwrap();
    assert_eq!(t.kind(), TransportKind::Local);
    assert_eq!(t.grant().unwrap().mode, Mode::Control);
    assert!(t.tool_names().await.unwrap().contains(&"echo".to_string()));
    t.ping().await.unwrap();
    let r = t.call_text("echo", json!({"a": 1})).await.unwrap();
    assert_eq!(serde_json::from_str::<serde_json::Value>(&r).unwrap(), json!({"a": 1}));
    t.close().await;
}

#[tokio::test]
async fn ssh_skips_login_noise_and_reads_mode_from_tools_without_a_grant() {
    let c = StdioConnector {
        cmd: ssh("me@noise-nogrant:2222"),
        client_name: "stdio-test".into(),
    };
    let conn = c.connect().await.unwrap();
    assert_eq!(conn.transport.kind(), TransportKind::Ssh);
    // task_add is a write tool: control.
    assert_eq!(conn.mode, Mode::Control);
    conn.transport.ping().await.unwrap();
}

#[tokio::test]
async fn concurrent_calls_are_matched_by_id() {
    let t = Arc::new(open(local(&[])).await.unwrap());
    let slow = {
        let t = t.clone();
        tokio::spawn(async move { t.call_text("slow", json!({"ms": 400})).await })
    };
    tokio::time::sleep(Duration::from_millis(50)).await;
    let started = std::time::Instant::now();
    let mut quick = Vec::new();
    for i in 0..10 {
        let t = t.clone();
        quick.push(tokio::spawn(async move { t.call_text("echo", json!({"i": i})).await }));
    }
    for (i, q) in quick.into_iter().enumerate() {
        let v: serde_json::Value = serde_json::from_str(&q.await.unwrap().unwrap()).unwrap();
        assert_eq!(v, json!({"i": i}));
    }
    assert!(started.elapsed() < Duration::from_millis(350), "echo waited for slow");
    assert_eq!(slow.await.unwrap().unwrap(), "slow done");
}

#[tokio::test]
async fn tool_errors_keep_the_host_code() {
    let t = open(local(&[])).await.unwrap();
    match t.call_text("fail", json!({})).await {
        // A 0.52 host sends only the finer jonggrang.code: mapped onto the
        // stable set, the finer one kept as detail (as the SDK does).
        Err(Error::Tool { code, detail, message, .. }) => {
            assert_eq!(code.as_deref(), Some("not_found"));
            assert_eq!(detail.as_deref(), Some("project_not_found"));
            assert_eq!(message, "no such project");
        }
        other => panic!("{other:?}"),
    }
    let e = t.call_text("nope", json!({})).await.unwrap_err();
    assert!(jg_bridge::is_unsupported(&e));
    // The connection is still fine.
    t.ping().await.unwrap();
}

#[tokio::test]
async fn events_wait_runs_in_a_second_process() {
    let t = open(local(&[])).await.unwrap();
    assert!(!t.has_long_poll_child());
    let main_pid = t.call_text("pid", json!({})).await.unwrap();
    let page = t.call_text("events_wait", json!({})).await.unwrap();
    assert!(t.has_long_poll_child());
    assert!(!page.contains(&format!("c{main_pid}")), "{page} from the main child");
    // Remote::subscribe long-polls (no push feed, no pane stream here).
    let r = Remote::new(Arc::new(t));
    assert!(r.transport().event_feed(Default::default(), None).is_none());
    assert!(matches!(r.pane_stream("w1:p1", None).await, Err(Error::VersionMismatch(_))));
    let _sub = r.subscribe(EventFilter::default(), None);
}

#[tokio::test]
async fn a_child_that_exits_fails_calls_with_a_connection_error() {
    let t = open(local(&[])).await.unwrap();
    let e = t.call_text("die", json!({})).await.unwrap_err();
    assert!(jg_bridge::is_connection_error(&e), "{e:?}");
    assert_eq!(stdio_code(&e), Some("exited"));
    assert!(e.to_string().contains("told to die"), "keeps stderr: {e}");
    let e = t.ping().await.unwrap_err();
    assert!(jg_bridge::is_connection_error(&e), "{e:?}");
}

#[tokio::test]
async fn ssh_failures_are_classified() {
    let cases = [
        ("me@hostkey", "ssh_host_key"),
        ("me@denied", "ssh_auth"),
        ("noroute", "unreachable"),
        ("me@missing", "jonggrang_missing"),
        ("me@old", "jonggrang_old"),
    ];
    for (target, code) in cases {
        let e = open(ssh(target)).await.err().expect(target);
        assert_eq!(stdio_code(&e), Some(code), "{target}: {e}");
    }
    let e = open(StdioCommand::ssh("box", Some(&PathBuf::from("/nonexistent/ssh"))).unwrap())
        .await
        .err()
        .unwrap();
    assert_eq!(stdio_code(&e), Some("ssh_missing"));
    let mut cmd = local(&[]);
    cmd.program = "/nonexistent/jonggrang".into();
    let e = open(cmd).await.err().unwrap();
    assert_eq!(stdio_code(&e), Some("jonggrang_missing"));
}

async fn wait_for(conn: &Connection, pred: impl Fn(&ConnState) -> bool) -> ConnState {
    let mut rx = conn.watch_state();
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let st = rx.borrow_and_update().clone();
            if pred(&st) {
                return st;
            }
            rx.changed().await.unwrap();
        }
    })
    .await
    .expect("state in time")
}

#[tokio::test]
async fn connection_reconnects_after_the_child_dies_and_stops_on_auth_failure() {
    let dir = tempfile::tempdir().unwrap();
    let b = Bridge::open(dir.path().join("jg"), dir.path().join("app"), "stdio-test")
        .unwrap()
        .with_ssh_path(Some(fake()));
    b.add_ssh_machine("me@box", Some("Box"), None).unwrap();
    let opts = ConnectOptions {
        ping_every: Some(Duration::from_millis(200)),
        backoff: Backoff {
            base: Duration::from_millis(50),
            max: Duration::from_millis(200),
            host_stopped: Duration::from_millis(50),
        },
        ..ConnectOptions::default()
    };
    let conn = b.connection("Box", opts.clone()).unwrap();
    let st = wait_for(&conn, ConnState::is_online).await;
    assert_eq!(st, ConnState::Online { transport: TransportKind::Ssh, mode: Mode::Control });
    let r = conn.remote().unwrap();
    let pid1 = r.transport().call_text("pid", json!({})).await.unwrap();
    // The child dies: the failed call reports it, the connection dials again.
    let _ = r.call("die", json!({})).await;
    let mut rx = conn.watch_remote();
    let pid2 = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let cur = rx.borrow_and_update().clone();
            if let Some(r2) = cur {
                if let Ok(p) = r2.transport().call_text("pid", json!({})).await {
                    if p != pid1 {
                        return p;
                    }
                }
            }
            rx.changed().await.unwrap();
        }
    })
    .await
    .expect("reconnected");
    assert_ne!(pid1, pid2);

    // A refused key does not retry on its own.
    b.add_ssh_machine("me@denied", Some("Locked"), None).unwrap();
    let conn = b.connection("Locked", opts).unwrap();
    let st = wait_for(&conn, ConnState::is_terminal).await;
    match st {
        ConnState::NotPaired { reason } => assert!(reason.starts_with("[ssh_auth]"), "{reason}"),
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn connect_once_reaches_a_local_machine() {
    let dir = tempfile::tempdir().unwrap();
    let b = Bridge::open(dir.path().join("jg"), dir.path().join("app"), "stdio-test")
        .unwrap()
        .with_jonggrang_path(Some(fake()));
    let r = b.connect_once("This computer", Some("/p")).await.unwrap();
    assert_eq!(r.transport().kind(), TransportKind::Local);
    r.transport().ping().await.unwrap();
}

#[test]
fn ssh_and_local_machines_are_saved_renamed_and_forgotten() {
    let dir = tempfile::tempdir().unwrap();
    let open = |j: Option<PathBuf>| {
        Bridge::open(dir.path().join("jg"), dir.path().join("app"), "stdio-test")
            .unwrap()
            .with_jonggrang_path(j)
    };
    // No local jonggrang: no built-in entry, and add_local refuses.
    let none = open(Some("/nonexistent/jonggrang".into()));
    assert!(none.machines().unwrap().is_empty());
    assert!(none.add_local_machine(None, None).is_err());

    let b = open(Some(fake()));
    let ms = b.machines().unwrap();
    assert_eq!(ms.len(), 1);
    assert_eq!((ms[0].kind, ms[0].store), ("local", "builtin"));
    assert_eq!(ms[0].machine.name, "This computer");
    assert!(b.forget("local").is_err(), "the built-in stays");

    assert!(b.add_ssh_machine("-oProxyCommand=evil", None, None).is_err());
    let m = b.add_ssh_machine("me@box:2222", None, None).unwrap();
    assert_eq!((m.name.as_str(), m.id.as_str()), ("me@box:2222", "ssh:me@box:2222"));
    b.add_ssh_machine("me@box:2222", Some("Box"), None).unwrap(); // same target: updated
    b.rename("Box", "Work box").unwrap();
    b.rename("local", "My laptop").unwrap(); // saves the built-in
    let ms = b.machines().unwrap();
    assert_eq!(ms.len(), 2, "{ms:?}");
    let s = ms.iter().find(|e| e.kind == "ssh").unwrap();
    assert_eq!(s.machine.name, "Work box");
    assert_eq!(s.target.as_deref(), Some("me@box:2222"));
    assert_eq!(s.store, "app");
    let l = ms.iter().find(|e| e.kind == "local").unwrap();
    assert_eq!((l.machine.name.as_str(), l.store), ("My laptop", "app"));
    let v = serde_json::to_value(s).unwrap();
    assert_eq!(v["kind"], "ssh");
    assert_eq!(v["transport"], "ssh");
    assert_eq!(v["target"], "me@box:2222");

    // A reopened bridge sees them.
    let b2 = open(Some(fake()));
    assert_eq!(b2.machines().unwrap().len(), 2);
    assert!(b2.connector_for("Work box").is_ok());
    b2.forget("Work box").unwrap();
    b2.forget("My laptop").unwrap();
    // Back to the built-in.
    let ms = b2.machines().unwrap();
    assert_eq!(ms.len(), 1);
    assert_eq!(ms[0].store, "builtin");
}

fn quick() -> ConnectOptions {
    ConnectOptions {
        ping_every: Some(Duration::from_millis(200)),
        backoff: Backoff {
            base: Duration::from_millis(50),
            max: Duration::from_millis(200),
            host_stopped: Duration::from_millis(50),
        },
        ..ConnectOptions::default()
    }
}

#[test]
fn session_goes_on_the_command_line_quoted() {
    // Local: plain arguments, no shell.
    let c = StdioCommand::local(&fake()).with_session(Some("it's $HOME"));
    assert_eq!(c.args, ["mcp", "--operator", "--session", "it's $HOME"]);
    assert_eq!(StdioCommand::local(&fake()).with_session(None).args, ["mcp", "--operator"]);

    // Ssh: no session keeps the old remote command.
    assert_eq!(ssh("me@box").args.last().unwrap(), SSH_REMOTE_COMMAND);
    assert_eq!(ssh_remote_command(None), SSH_REMOTE_COMMAND);
    let c = ssh("me@box").with_session(Some("proj"));
    let remote = c.args.last().unwrap();
    assert_eq!(c.args[c.args.len() - 2], "me@box", "target stays before the command");
    assert!(remote.starts_with("sh -lc '"), "{remote}");
    assert!(remote.contains(r#"--session '\''proj'\''"#), "{remote}");

    assert_eq!(shell_quote("a'b"), r#"'a'\''b'"#);
    assert_eq!(check_session(Some("  ")).unwrap(), None);
    assert_eq!(check_session(Some(" s1 ")).unwrap().as_deref(), Some("s1"));
    assert!(check_session(Some("-x")).is_err());
    assert!(check_session(Some("a\nb")).is_err());
    assert!(check_session(Some(&"x".repeat(129))).is_err());
}

/// The ssh remote command, run by a real `sh -c` (as sshd runs it through
/// the login shell), hands jonggrang the session byte for byte, whatever
/// quotes and `$` it holds; from `PATH` and from `~/.local/bin`.
#[test]
fn ssh_remote_command_survives_two_shells() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path().join("bin");
    let home = dir.path().join("home");
    let local_bin = home.join(".local/bin");
    std::fs::create_dir_all(&bin).unwrap();
    std::fs::create_dir_all(&local_bin).unwrap();
    for (d, tag) in [(&bin, "path"), (&local_bin, "home")] {
        let p = d.join("jonggrang");
        std::fs::write(&p, format!("#!/bin/sh\necho {tag}\nprintf '%s\\n' \"$@\"\n")).unwrap();
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let session = "we'ird $USER `id` \"s\" ;x";
    let cmd = ssh_remote_command(Some(session));
    let run = |path: String| {
        let out = std::process::Command::new("/bin/sh")
            .arg("-c")
            .arg(&cmd)
            .env_clear()
            .env("PATH", path)
            .env("HOME", &home)
            .output()
            .unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    };
    let want = |tag: &str| format!("{tag}\nmcp\n--operator\n--session\n{session}\n");
    assert_eq!(run(format!("{}:/usr/bin:/bin", bin.display())), want("path"));
    assert_eq!(run("/usr/bin:/bin".into()), want("home"));
}

#[test]
fn sessions_are_saved_listed_and_survive_old_stores() {
    let dir = tempfile::tempdir().unwrap();
    let app = dir.path().join("app");
    // A store written before `session` existed.
    std::fs::create_dir_all(&app).unwrap();
    std::fs::write(
        app.join("stdio-machines.json"),
        r#"{"machines":[{"name":"Old","id":"ssh:me@old","ticket":"me@old","mode":"control","added":1,"transport":"ssh"}]}"#,
    )
    .unwrap();
    let open = || {
        Bridge::open(dir.path().join("jg"), &app, "stdio-test")
            .unwrap()
            .with_jonggrang_path(Some(fake()))
            .with_ssh_path(Some(fake()))
    };
    let b = open();
    let ms = b.machines().unwrap();
    let old = ms.iter().find(|e| e.machine.name == "Old").unwrap();
    assert_eq!(old.session, None);
    assert_eq!(serde_json::to_value(old).unwrap()["session"], serde_json::Value::Null);

    b.add_ssh_machine("me@box", Some("Box"), Some("proj")).unwrap();
    b.add_local_machine(None, Some("  ")).unwrap(); // blank: none
    assert!(b.add_ssh_machine("me@bad", None, Some("-x")).is_err());

    let b2 = open();
    let ms = b2.machines().unwrap();
    let by = |n: &str| ms.iter().find(|e| e.machine.name == n).unwrap().clone();
    assert_eq!(by("Box").session.as_deref(), Some("proj"));
    assert_eq!(by("This computer").session, None);
    assert_eq!(by("Old").session, None);
    let cmd = b2.stdio_command_for("Box").unwrap().unwrap();
    assert!(cmd.args.last().unwrap().contains("--session"), "{cmd:?}");

    // Set and clear, persisted.
    let e = b2.set_machine_session("local", Some("work"), None).unwrap();
    assert_eq!((e.kind, e.session.as_deref()), ("local", Some("work")));
    let cmd = b2.stdio_command_for("local").unwrap().unwrap();
    assert_eq!(cmd.args[cmd.args.len() - 2..], ["--session", "work"]);
    b2.set_machine_session("Box", None, None).unwrap();
    let b3 = open();
    let ms = b3.machines().unwrap();
    let by = |n: &str| ms.iter().find(|e| e.machine.name == n).unwrap().clone();
    assert_eq!(by("Box").session, None);
    assert_eq!(by("This computer").session.as_deref(), Some("work"));
    // The file leaves an unset session out.
    let text = std::fs::read_to_string(app.join("stdio-machines.json")).unwrap();
    assert_eq!(text.matches("\"session\"").count(), 1, "{text}");
    assert!(b3.set_machine_session("nope", Some("x"), None).is_err());
}

/// Waits until the connection's host answers `argv` with `want`.
async fn wait_argv(conn: &Connection, want: &[&str]) {
    let mut rx = conn.watch_remote();
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let cur = rx.borrow_and_update().clone();
            if let Some(r) = cur {
                if let Ok(t) = r.transport().call_text("argv", json!({})).await {
                    if serde_json::from_str::<Vec<String>>(&t).unwrap() == want {
                        return;
                    }
                }
            }
            rx.changed().await.unwrap();
        }
    })
    .await
    .unwrap_or_else(|_| panic!("reconnected with {want:?}"));
}

async fn pid(conn: &Connection) -> String {
    conn.remote().unwrap().transport().call_text("pid", json!({})).await.unwrap()
}

#[tokio::test]
async fn set_machine_session_reconnects_with_the_new_session() {
    let dir = tempfile::tempdir().unwrap();
    let b = Bridge::open(dir.path().join("jg"), dir.path().join("app"), "stdio-test")
        .unwrap()
        .with_jonggrang_path(Some(fake()));
    b.add_local_machine(None, Some("first")).unwrap();
    let conn = b.connection("This computer", quick()).unwrap();
    assert_eq!(conn.machine(), Some("local"));
    wait_for(&conn, ConnState::is_online).await;
    wait_argv(&conn, &["mcp", "--operator", "--session", "first"]).await;
    let pid1 = pid(&conn).await;

    // Another machine's session leaves this connection alone.
    b.add_ssh_machine("me@box", Some("Box"), None).unwrap();
    b.set_machine_session("Box", Some("x"), Some(&conn)).unwrap();
    assert_eq!(pid(&conn).await, pid1);

    b.set_machine_session("This computer", Some("second"), Some(&conn)).unwrap();
    wait_argv(&conn, &["mcp", "--operator", "--session", "second"]).await;
    assert_ne!(pid(&conn).await, pid1);

    // Cleared: the host's default again.
    b.set_machine_session("local", None, Some(&conn)).unwrap();
    wait_argv(&conn, &["mcp", "--operator"]).await;
}

/// The app following a project's session moves the live connection but
/// never writes the saved machine (a test run once left "This computer"
/// pointing at a stopped throwaway session).
#[tokio::test]
async fn follow_session_reconnects_without_saving() {
    let dir = tempfile::tempdir().unwrap();
    let app = dir.path().join("app");
    let b = Bridge::open(dir.path().join("jg"), &app, "stdio-test")
        .unwrap()
        .with_jonggrang_path(Some(fake()));
    b.add_local_machine(None, Some("saved")).unwrap();
    let before = std::fs::read(app.join("stdio-machines.json")).unwrap();
    let conn = b.connection("This computer", quick()).unwrap();
    wait_for(&conn, ConnState::is_online).await;
    wait_argv(&conn, &["mcp", "--operator", "--session", "saved"]).await;

    let e = b.follow_session("local", Some("proj"), Some(&conn)).unwrap();
    assert_eq!(e.session.as_deref(), Some("proj"));
    wait_argv(&conn, &["mcp", "--operator", "--session", "proj"]).await;
    assert_eq!(std::fs::read(app.join("stdio-machines.json")).unwrap(), before);
    let saved = b.machines().unwrap();
    assert_eq!(saved.iter().find(|m| m.machine.id == "local").unwrap().session.as_deref(), Some("saved"));
    assert_eq!(b.followed_session("local"), Some(Some("proj".into())));

    // A new connection dials the saved session again.
    let conn2 = b.connection("local", quick()).unwrap();
    assert_eq!(b.followed_session("local"), None);
    wait_for(&conn2, ConnState::is_online).await;
    wait_argv(&conn2, &["mcp", "--operator", "--session", "saved"]).await;

    // The user's own choice is saved and replaces a followed session.
    b.follow_session("local", Some("other"), None).unwrap();
    b.set_machine_session("local", Some("mine"), Some(&conn2)).unwrap();
    assert_eq!(b.followed_session("local"), None);
    wait_argv(&conn2, &["mcp", "--operator", "--session", "mine"]).await;
    assert!(b.follow_session("nope", Some("x"), None).is_err());
    conn.stop();
    conn2.stop();
}

/// Against a real local `jonggrang mcp --operator`: `cargo test -- --ignored`.
#[tokio::test]
#[ignore]
async fn real_local_jonggrang() {
    let bin = jg_bridge::find_jonggrang(None).expect("jonggrang on PATH or ~/.local/bin");
    let t = StdioTransport::open(StdioCommand::local(&bin), "stdio-test").await.unwrap();
    assert!(t.grant().is_some());
    let tools = t.tool_names().await.unwrap();
    assert!(tools.iter().any(|t| t == "pane_read"), "{tools:?}");
    t.ping().await.unwrap();
    let r = Remote::new(Arc::new(t));
    r.call("projects_list", json!({})).await.unwrap();
    let page = r.transport().call_text("events_wait", json!({"timeout": 1})).await.unwrap();
    assert!(page.contains("cursor"));
    r.transport().close().await;
    let _ = jg_bridge::saved_ssh_machines(Some(&bin)).await;
}
