//! Tests without a network: event decoding, the connection state machine and
//! its driver (with a fake connector and paused time), the typed calls over
//! a mock transport, and the machine store.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use jg_bridge::{
    effective_mode, Backoff, BoxFut, Bridge, CandiAction, ConnState, ConnectOptions, Connected,
    Connection, Connector, Effect, Error, Event, EventFilter, Fsm, Input, LedgerFamily, Mode,
    MockTransport, Remote, Result, TransportKind,
};
use serde_json::json;

// --- events ---

#[test]
fn decodes_the_documented_events_wait_example() {
    let page: jg_bridge::jonggrang_sdk::EventsPage = serde_json::from_value(json!({
        "cursor": "c2",
        "events": [
            {"agent_status": "idle", "from": "working", "kind": "pane.agent_status_changed",
             "pane": "w1:p3", "project": "/home/me/code/app", "tab": "w1:t1", "workspace": "w1"},
            {"agent": "a2", "at": "2026-12-29T06:49:32Z", "kind": "task.done",
             "project": "/home/me/code/app", "seq": 412, "task": "login-form"}
        ]
    }))
    .unwrap();
    let b = jg_bridge::EventBatch::decode(page);
    assert_eq!(b.cursor, "c2");
    assert!(!b.reset);
    assert_eq!(
        b.events[0],
        Event::AgentStatus {
            pane: Some("w1:p3".into()),
            tab: Some("w1:t1".into()),
            workspace: Some("w1".into()),
            project: Some("/home/me/code/app".into()),
            status: Some("idle".into()),
            from: Some("working".into()),
        }
    );
    match &b.events[1] {
        Event::Ledger(l) => {
            assert_eq!(l.family, LedgerFamily::Task);
            assert_eq!(l.action, "done");
            assert_eq!(l.seq, Some(412));
            assert_eq!(l.task.as_deref(), Some("login-form"));
            assert_eq!(l.agent.as_deref(), Some("a2"));
        }
        other => panic!("want ledger, got {other:?}"),
    }
    assert!(b.events[1].touches_board());
    assert_eq!(b.events[1].project(), Some("/home/me/code/app"));
}

#[test]
fn decodes_every_family_and_keeps_unknown_kinds() {
    let d = |v| Event::decode(v);
    assert!(matches!(
        d(json!({"kind": "workspace.created", "workspace": "w2"})),
        Event::Workspace { action: CandiAction::Created, .. }
    ));
    assert!(matches!(
        d(json!({"kind": "tab.renamed", "tab": "w1:t2"})),
        Event::Tab { action: CandiAction::Renamed, .. }
    ));
    let p = d(json!({"kind": "pane.closed", "pane": "w1:p4"}));
    assert!(matches!(&p, Event::Pane { action: CandiAction::Closed, pane: Some(x), .. } if x == "w1:p4"));
    assert!(p.touches_layout());
    assert!(matches!(
        d(json!({"kind": "pane.zoomed"})),
        Event::Pane { action: CandiAction::Other(ref s), .. } if s == "zoomed"
    ));
    assert!(matches!(d(json!({"kind": "pane.output_matched", "pane": "w1:p1"})), Event::OutputMatched { .. }));
    for (k, f) in [
        ("review.approved", LedgerFamily::Review),
        ("agent.start", LedgerFamily::Agent),
        ("lease.released", LedgerFamily::Lease),
        ("operator.call", LedgerFamily::Operator),
    ] {
        match d(json!({"kind": k, "data": {"x": 1}})) {
            Event::Ledger(l) => {
                assert_eq!(l.family, f);
                assert_eq!(l.data, Some(json!({"x": 1})));
            }
            other => panic!("{k}: {other:?}"),
        }
    }
    assert!(matches!(d(json!({"kind": "weird.thing"})), Event::Unknown { ref kind, .. } if kind == "weird.thing"));
    assert!(matches!(d(json!({"kind": "task"})), Event::Unknown { .. }));
    assert!(matches!(d(json!({"no": "kind"})), Event::Unknown { ref kind, .. } if kind.is_empty()));
}

#[tokio::test]
async fn subscription_follows_the_cursor_reports_reset_and_skips_empty_pages() {
    let mock = MockTransport::new();
    mock.reply_json("events_wait", json!({"cursor": "c1", "events": [], "reset": true}))
        .reply_json("events_wait", json!({"cursor": "c2", "events": []}))
        .reply_json("events_wait", json!({"cursor": "c3", "events": [{"kind": "task.added", "task": "t9"}]}))
        .fail("events_wait", || Error::Closed("gone".into()));
    let remote = Remote::new(Arc::new(mock.clone())).with_project("app");
    let mut sub = remote.subscribe(
        EventFilter {
            kinds: vec!["task".into()],
            ..Default::default()
        },
        Some("c0".into()),
    );

    let b = sub.next().await.unwrap().unwrap();
    assert!(b.reset);
    assert!(b.events.is_empty());
    let b = sub.next().await.unwrap().unwrap();
    assert_eq!(b.cursor, "c3");
    assert!(matches!(&b.events[0], Event::Ledger(l) if l.task.as_deref() == Some("t9")));
    assert!(matches!(sub.next().await, Some(Err(Error::Closed(_)))));
    assert!(sub.next().await.is_none());
    assert_eq!(sub.cursor().as_deref(), Some("c3"));

    let calls = mock.calls_of("events_wait");
    let cursors: Vec<_> = calls.iter().map(|a| a["cursor"].clone()).collect();
    assert_eq!(cursors, vec![json!("c0"), json!("c1"), json!("c2"), json!("c3")]);
    assert_eq!(calls[0]["kinds"], json!(["task"]));
    assert_eq!(calls[0]["project"], json!("app"));
}

// --- typed calls ---

#[tokio::test]
async fn typed_calls_fill_the_project_and_decode() {
    let mock = MockTransport::new();
    mock.reply_json(
        "team_status",
        json!({"project": "/p", "tasks": [{"id": "t1", "title": "x", "status": "review"}],
               "agents": [{"id": "a1", "name": "worker-1", "status": "idle", "new_field": 3}]}),
    );
    mock.reply("pane_read", "\u{1b}[31mred\u{1b}[0m");
    mock.reply("review_approve", "(ok)");
    let r = Remote::new(Arc::new(mock.clone())).with_project("app");

    let board = r.team_status().await.unwrap();
    assert_eq!(board.tasks[0].id, "t1");
    let agents = r.agents().await.unwrap();
    assert_eq!(agents[0].name, "worker-1");
    assert_eq!(agents[0].extra["new_field"], json!(3));
    // A scrollback read goes out as ANSI and comes back plain (a plain-text
    // one makes candi before 0.54 scroll an idle full-screen agent).
    assert_eq!(r.pane_read("w1:p1", Some(50), false).await.unwrap(), "red");
    r.review_approve("t1", Some("lgtm")).await.unwrap();

    let calls = mock.calls();
    assert_eq!(calls[0], ("team_status".into(), json!({"project": "app"})));
    // SDK 0.51: pane tools take `project` (a bare id means that project's
    // session); a 0.50 host ignores the argument.
    assert_eq!(calls[2], ("pane_read".into(), json!({"pane": "w1:p1", "lines": 50, "ansi": true, "project": "app"})));
    assert_eq!(
        calls[3],
        ("review_approve".into(), json!({"task": "t1", "note": "lgtm", "project": "app"}))
    );
    assert!(matches!(r.task_get("nope").await, Err(Error::Tool { .. })));
}

#[tokio::test]
async fn snapshot_lists_tool_failures_but_fails_on_connection_errors() {
    let mock = MockTransport::new();
    mock.reply_json("projects_list", json!({"projects": [{"name": "app", "path": "/p", "running": true}]}))
        .fail("team_status", || Error::Tool { tool: "team_status".into(), message: "several projects".into(), code: None, detail: None })
        .reply_json("workspace_list", json!({"workspaces": [{"id": "w1", "focused": true}]}))
        .reply_json("tab_list", json!({"tabs": []}))
        .reply_json("pane_list", json!({"panes": [{"id": "w1:p1", "kind": "agent"}]}));
    let r = Remote::new(Arc::new(mock.clone()));
    let s = r.snapshot().await.unwrap();
    assert_eq!(s.projects.projects[0].name, "app");
    assert!(s.board.is_none());
    assert_eq!(s.errors.len(), 1);
    assert_eq!(s.panes.panes[0].id, "w1:p1");

    // A connection error fails the whole snapshot.
    let mock2 = MockTransport::new();
    mock2
        .reply_json("projects_list", json!({}))
        .reply_json("team_status", json!({}))
        .reply_json("workspace_list", json!({}))
        .fail("tab_list", || Error::Revoked("bye".into()))
        .reply_json("pane_list", json!({}));
    let r2 = Remote::new(Arc::new(mock2));
    assert!(matches!(r2.snapshot().await, Err(Error::Revoked(_))));
}

#[test]
fn effective_mode_follows_the_listed_tools() {
    let ro: Vec<String> = ["team_status", "task_list", "events_wait"].map(String::from).to_vec();
    let rw: Vec<String> = ["team_status", "task_add"].map(String::from).to_vec();
    assert_eq!(effective_mode(Mode::Control, &ro), Mode::ReadOnly);
    assert_eq!(effective_mode(Mode::Full, &rw), Mode::Full);
    assert_eq!(effective_mode(Mode::ReadOnly, &rw), Mode::Control);
}

// --- the state machine ---

fn fsm(required: Option<Mode>) -> Fsm {
    Fsm::new(Backoff::default(), required)
}

const ONLINE: Input = Input::Connected {
    transport: TransportKind::Iroh,
    mode: Mode::Control,
};

#[test]
fn fsm_connects_backs_off_and_resets() {
    let mut m = fsm(None);
    assert_eq!(*m.state(), ConnState::Idle);
    assert_eq!(m.step(Input::Start), Effect::Dial);
    assert_eq!(*m.state(), ConnState::Connecting { attempt: 1 });

    let mut delays = Vec::new();
    for _ in 0..8 {
        match m.step(Input::Failed(Error::Unreachable("down".into()))) {
            Effect::Wait(d) => delays.push(d.as_millis()),
            e => panic!("{e:?}"),
        }
        assert!(matches!(m.state(), ConnState::Offline { .. }));
        assert_eq!(m.step(Input::RetryNow), Effect::Dial);
    }
    assert_eq!(delays, vec![500, 1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    assert_eq!(*m.state(), ConnState::Connecting { attempt: 9 });

    assert_eq!(m.step(ONLINE), Effect::None);
    assert_eq!(
        *m.state(),
        ConnState::Online {
            transport: TransportKind::Iroh,
            mode: Mode::Control
        }
    );
    // A dropped connection dials again at once, from attempt 1.
    assert_eq!(m.step(Input::Lost(Error::Closed("reset".into()))), Effect::Dial);
    assert_eq!(*m.state(), ConnState::Connecting { attempt: 1 });
    // Then backs off from the base again.
    assert_eq!(
        m.step(Input::Failed(Error::Unreachable("x".into()))),
        Effect::Wait(Duration::from_millis(500))
    );
}

#[test]
fn fsm_stops_on_revoke_not_paired_mode_and_version() {
    let cases: Vec<(Error, fn(&ConnState) -> bool)> = vec![
        (Error::Revoked("r".into()), |s| matches!(s, ConnState::Revoked { .. })),
        (Error::NotPaired("n".into()), |s| matches!(s, ConnState::NotPaired { .. })),
        (Error::ModeTooLow("m".into()), |s| matches!(s, ConnState::ModeTooLow { .. })),
        (Error::VersionMismatch("v".into()), |s| matches!(s, ConnState::Incompatible { .. })),
    ];
    for (e, want) in cases {
        let mut m = fsm(None);
        m.step(Input::Start);
        m.step(ONLINE);
        assert_eq!(m.step(Input::Lost(e)), Effect::Close);
        assert!(want(m.state()), "{:?}", m.state());
        assert!(m.state().is_terminal());
        // Stale inputs change nothing; only the user restarts it.
        assert_eq!(m.step(Input::RetryNow), Effect::None);
        assert_eq!(m.step(Input::Lost(Error::Closed("x".into()))), Effect::None);
        assert_eq!(m.step(Input::Start), Effect::Dial);
    }
}

#[test]
fn fsm_mode_too_low_when_the_grant_is_below_the_requirement() {
    let mut m = fsm(Some(Mode::Control));
    m.step(Input::Start);
    let e = m.step(Input::Connected {
        transport: TransportKind::Lite,
        mode: Mode::ReadOnly,
    });
    assert_eq!(e, Effect::Close);
    assert!(matches!(
        m.state(),
        ConnState::ModeTooLow { required: Some(Mode::Control), granted: Some(Mode::ReadOnly), .. }
    ));
}

#[test]
fn fsm_mode_changed_redials_and_host_stopped_waits_longer() {
    let mut m = fsm(None);
    m.step(Input::Start);
    m.step(ONLINE);
    assert_eq!(m.step(Input::Lost(Error::ModeChanged("now read-only".into()))), Effect::Dial);
    m.step(ONLINE);
    assert_eq!(
        m.step(Input::Lost(Error::HostStopped("bye".into()))),
        Effect::Wait(Duration::from_secs(5))
    );
    assert_eq!(m.step(Input::Stop), Effect::Close);
    assert_eq!(*m.state(), ConnState::Stopped);
    assert_eq!(m.step(Input::Start), Effect::None);
}

// --- the driver ---

/// A connector that plays a script of dial results.
struct Script {
    steps: Mutex<Vec<std::result::Result<MockTransport, Error>>>,
    dials: AtomicUsize,
}

impl Connector for Script {
    fn connect(&self) -> BoxFut<'_, Result<Connected>> {
        self.dials.fetch_add(1, Ordering::SeqCst);
        let next = {
            let mut s = self.steps.lock().unwrap();
            if s.len() > 1 { s.remove(0) } else { s[0].clone() }
        };
        Box::pin(async move {
            next.map(|t| Connected {
                transport: Arc::new(t),
                mode: Mode::Control,
            })
        })
    }
}

async fn wait_for(conn: &Connection, pred: impl Fn(&ConnState) -> bool) -> ConnState {
    let mut rx = conn.watch_state();
    loop {
        let s = rx.borrow_and_update().clone();
        if pred(&s) {
            return s;
        }
        rx.changed().await.unwrap();
    }
}

#[tokio::test(start_paused = true)]
async fn connection_retries_reconnects_after_a_lost_call_and_stops_on_revoke() {
    let first = MockTransport::new();
    first.fail("team_status", || Error::Closed("stream reset".into()));
    let second = MockTransport::new();
    second.fail("team_status", || Error::Revoked("revoked by owner".into()));
    let script = Arc::new(Script {
        steps: Mutex::new(vec![
            Err(Error::Unreachable("down".into())),
            Err(Error::Unreachable("down".into())),
            Ok(first.clone()),
            Ok(second.clone()),
        ]),
        dials: AtomicUsize::new(0),
    });
    let conn = Connection::spawn(
        script.clone(),
        ConnectOptions {
            project: Some("app".into()),
            ping_every: None,
            ..Default::default()
        },
    );

    let remote = conn.wait_online().await.unwrap();
    assert_eq!(script.dials.load(Ordering::SeqCst), 3);
    assert_eq!(remote.project(), Some("app"));

    // A call sees the connection drop: the driver closes it and dials again.
    assert!(remote.team_status().await.is_err());
    wait_for(&conn, |s| s.is_online() && script.dials.load(Ordering::SeqCst) == 4).await;
    assert!(first.closed());

    // The host revokes the device: terminal, no more dials.
    let remote = conn.remote().unwrap();
    assert!(remote.team_status().await.is_err());
    let s = wait_for(&conn, |s| s.is_terminal()).await;
    assert!(matches!(s, ConnState::Revoked { ref reason } if reason == "revoked by owner"));
    assert!(conn.remote().is_none());
    assert!(second.closed());
    tokio::time::sleep(Duration::from_secs(120)).await;
    assert_eq!(script.dials.load(Ordering::SeqCst), 4);
    assert!(matches!(conn.wait_online().await, Err(Error::Revoked(_))));

    conn.stop();
    wait_for(&conn, |s| *s == ConnState::Stopped).await;
}

#[tokio::test(start_paused = true)]
async fn connection_notices_a_dead_link_by_ping() {
    let t = MockTransport::new();
    let script = Arc::new(Script {
        steps: Mutex::new(vec![Ok(t.clone())]),
        dials: AtomicUsize::new(0),
    });
    let conn = Connection::spawn(
        script.clone(),
        ConnectOptions {
            ping_every: Some(Duration::from_secs(10)),
            ..Default::default()
        },
    );
    conn.wait_online().await.unwrap();
    t.set_ping_failure(Some("timed out"));
    // The ping fails, it redials (the same mock: online again).
    wait_for(&conn, |_| script.dials.load(Ordering::SeqCst) >= 2).await;
    t.set_ping_failure(None);
    wait_for(&conn, |s| s.is_online()).await;
}

// --- the store ---

#[test]
fn bridge_store_keeps_lite_machines_apart_and_fallbacks() {
    let dir = tempfile::tempdir().unwrap();
    let tunnel = dir.path().join("tunnel");
    let app = dir.path().join("app");
    // No local jonggrang, so no built-in "This computer" entry.
    let b = Bridge::open(&tunnel, &app, "test")
        .unwrap()
        .with_jonggrang_path(Some("/nonexistent/jonggrang".into()));
    assert_eq!(b.device_id().len(), 64);
    assert!(tunnel.join("device.key").exists());
    // Same key on reopen.
    let b2 = Bridge::open(&tunnel, &app, "test").unwrap();
    assert_eq!(b.device_id(), b2.device_id());
    assert!(b.machines().unwrap().is_empty());
    assert!(b.machine("nope").is_err());

    let host = "a".repeat(64);
    let mk = |name: &str, transport: &str, ticket: &str| jg_bridge::Machine {
        name: name.into(),
        id: format!("{name}-{host}"),
        ticket: ticket.into(),
        mode: Mode::Control,
        added: 1,
        expires: None,
        transport: transport.into(),
        lite: Vec::new(),
    };
    // As the SDK's pairing would save them: iroh in the tunnel dir, lite in the app dir.
    jg_bridge::jonggrang_sdk::FileStore::new(&tunnel)
        .save_machine(&mk("work", "iroh", "jgt1xyz"))
        .unwrap();
    jg_bridge::jonggrang_sdk::FileStore::new(&app)
        .save_machine(&mk("pi", "lite", "192.168.1.5:7394"))
        .unwrap();
    b.set_lite_fallback("work", &["192.168.1.9", "ws://10.0.0.2:7394/jonggrang-lite/1"])
        .unwrap();
    assert!(b.set_lite_fallback("work", &["not a url://"]).is_err());
    let all = b.machines().unwrap();
    assert_eq!(all.len(), 2);
    assert_eq!((all[0].machine.name.as_str(), all[0].store), ("work", "jonggrang"));
    assert_eq!(all[0].lite_fallback.len(), 2);
    assert_eq!((all[1].machine.name.as_str(), all[1].store), ("pi", "app"));
    assert_eq!(b.connector("work").unwrap().machine.lite.len(), 2);
    assert!(b.set_lite_fallback("pi", &["192.168.1.9"]).is_err());

    let renamed = b.rename("pi", "pi-lab").unwrap();
    assert_eq!(renamed.name, "pi-lab");
    assert!(b.machine("pi-lab").unwrap().is_lite());
    b.forget("work").unwrap();
    assert_eq!(b.machines().unwrap().len(), 1);
    assert!(b.connector("work").is_err());
}

#[test]
fn inspect_uri_reads_the_spec_vectors() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../jonggrang2/docs/api/pair-uri-vectors.json"
    );
    let Ok(text) = std::fs::read_to_string(path) else {
        eprintln!("skipped: {path} not found");
        return;
    };
    let v: serde_json::Value = serde_json::from_str(&text).unwrap();
    let mut seen = 0;
    for case in v["valid"].as_array().unwrap() {
        let uri = case["uri"].as_str().unwrap();
        let want = &case["want"];
        let offer = Bridge::inspect_uri(uri).unwrap_or_else(|e| panic!("{uri}: {e}"));
        assert_eq!(offer.transport, want["transport"].as_str().unwrap());
        assert_eq!(offer.name.as_deref(), want["name"].as_str());
        if let Some(exp) = want["expires"].as_u64() {
            assert_eq!(offer.expires, Some(exp));
        }
        seen += 1;
    }
    assert!(seen > 0);
    for case in v["invalid"].as_array().unwrap() {
        let uri = case["uri"].as_str().unwrap_or_default();
        assert!(Bridge::inspect_uri(uri).is_err(), "accepted {uri}");
    }
}

#[tokio::test]
async fn empty_task_list_text_decodes_as_no_tasks() {
    // The host answers an empty task_list with the text "no tasks", not `[]`.
    let mock = MockTransport::new();
    mock.reply("task_list", "no tasks");
    let remote = Remote::new(Arc::new(mock.clone()));
    assert!(remote.task_list(None).await.unwrap().is_empty());
    assert!(remote.reviews().await.unwrap().is_empty());
}
