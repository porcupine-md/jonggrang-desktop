//! The stdio transport against a fake operator server
//! (`tests/fixtures/fake_operator.py`, also standing in for `ssh`), and
//! the ssh/local machine store. Unix desktop only.
#![cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use jg_bridge::{
    stdio_code, Backoff, Bridge, ConnState, ConnectOptions, Connection, Connector, Error,
    EventFilter, Mode, Remote, StdioCommand, StdioConnector, StdioTransport, Transport,
    TransportKind,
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
        Err(Error::Tool { code, message, .. }) => {
            assert_eq!(code.as_deref(), Some("project_not_found"));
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
    b.add_ssh_machine("me@box", Some("Box")).unwrap();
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
    b.add_ssh_machine("me@denied", Some("Locked")).unwrap();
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
    assert!(none.add_local_machine(None).is_err());

    let b = open(Some(fake()));
    let ms = b.machines().unwrap();
    assert_eq!(ms.len(), 1);
    assert_eq!((ms[0].kind, ms[0].store), ("local", "builtin"));
    assert_eq!(ms[0].machine.name, "This computer");
    assert!(b.forget("local").is_err(), "the built-in stays");

    assert!(b.add_ssh_machine("-oProxyCommand=evil", None).is_err());
    let m = b.add_ssh_machine("me@box:2222", None).unwrap();
    assert_eq!((m.name.as_str(), m.id.as_str()), ("me@box:2222", "ssh:me@box:2222"));
    b.add_ssh_machine("me@box:2222", Some("Box")).unwrap(); // same target: updated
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
