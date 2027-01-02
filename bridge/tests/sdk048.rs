//! The 0.48 additions over a mock transport: push events with reset and
//! `data.delta`, the pane stream, the new typed tools, the 0.47 fallbacks,
//! and the lite-fallbacks.json migration.

use std::sync::Arc;

use jg_bridge::api::BoardStatus;
use jg_bridge::{
    apply_delta, is_unsupported, is_valid_key, Bridge, Error, Event, EventFilter, MockTransport,
    Mode, PaneEvent, Remote,
};
use serde_json::json;

fn remote(t: &MockTransport) -> Remote {
    Remote::new(Arc::new(t.clone())).with_project("app")
}

fn task_done(delta: bool) -> serde_json::Value {
    let mut ev = json!({"kind": "task.done", "project": "/p", "seq": 9, "task": "t1", "agent": "a2"});
    if delta {
        ev["data"] = json!({"delta": {
            "task": {"id": "t1", "title": "Login", "status": "done", "assignee": "a2",
                     "paths": ["src/**"], "deps": ["t0"]},
            "leases": [],
            "agent": {"id": "a2", "name": "worker-1", "status": "idle", "pane_id": "w1:p2",
                      "context_used": 0.4}
        }});
    }
    ev
}

#[tokio::test]
async fn subscribe_uses_push_when_offered_and_reports_reset() {
    let t = MockTransport::new();
    t.set_push(true);
    let r = remote(&t);
    let mut sub = r.subscribe(
        EventFilter {
            kinds: vec!["task".into()],
            ..EventFilter::default()
        },
        Some("c0".into()),
    );
    // The feed was opened with the Remote's project and the cursor.
    let feeds = t.feeds();
    assert_eq!(feeds.len(), 1);
    assert_eq!(feeds[0].0.project.as_deref(), Some("app"));
    assert_eq!(feeds[0].1.as_deref(), Some("c0"));

    t.push_event(Ok(json!({"kind": "reset", "cursor": "c5"})));
    let b = sub.next().await.unwrap().unwrap();
    assert!(b.reset && b.events.is_empty());
    assert_eq!(b.cursor, "c5");

    t.push_event(Ok(task_done(true)));
    let b = sub.next().await.unwrap().unwrap();
    assert!(!b.reset);
    assert_eq!(b.events.len(), 1);
    assert!(!b.events[0].needs_board_refetch());
    // No long-poll happened.
    assert!(t.calls_of("events_wait").is_empty());

    t.push_event(Err(Error::Closed("gone".into())));
    assert!(sub.next().await.unwrap().is_err());
    assert!(sub.next().await.is_none());
}

#[tokio::test]
async fn subscribe_long_polls_a_host_without_push() {
    let t = MockTransport::new();
    t.reply_json("events_wait", json!({"cursor": "c1", "events": [task_done(false)]}));
    let mut sub = remote(&t).subscribe(EventFilter::default(), None);
    let b = sub.next().await.unwrap().unwrap();
    assert!(b.events[0].needs_board_refetch());
    assert!(!t.calls_of("events_wait").is_empty());
    assert!(t.feeds().is_empty());
}

#[test]
fn delta_patches_the_board() {
    let Event::Ledger(ev) = Event::decode(task_done(true)) else {
        panic!("not a ledger event")
    };
    let mut board: BoardStatus = serde_json::from_value(json!({
        "tasks": [{"id": "t1", "title": "Login", "status": "running", "assignee": "a2"}],
        "agents": [{"id": "a2", "name": "worker-1", "status": "working"}],
        "leases": [{"glob": "src/**", "holder": "a2", "task": "t1"}],
        "approvals": []
    }))
    .unwrap();
    assert!(apply_delta(&mut board, &ev));
    assert_eq!(board.tasks[0].status.as_deref(), Some("done"));
    assert_eq!(board.tasks[0].deps.as_deref(), Some(&["t0".to_string()][..]));
    assert!(board.leases.is_empty());
    assert_eq!(board.agents[0].status.as_deref(), Some("idle"));
    assert_eq!(board.agents[0].pane.as_deref(), Some("w1:p2"));

    // A deleted task goes away; an event without delta patches nothing.
    let del = json!({"kind": "task.cancelled", "task": "t1", "data": {"delta": {"task": null}}});
    let Event::Ledger(del) = Event::decode(del) else { panic!() };
    assert!(apply_delta(&mut board, &del));
    assert!(board.tasks.is_empty());
    let Event::Ledger(old) = Event::decode(task_done(false)) else { panic!() };
    assert!(!apply_delta(&mut board, &old));
}

#[test]
fn decodes_the_048_event_kinds() {
    let e = Event::decode(json!({"kind": "pane.process", "pane": "w1:p1", "state": "started"}));
    assert!(matches!(e, Event::PaneChange { ref what, .. } if what == "process"));
    let e = Event::decode(json!({"kind": "layout.changed", "tab": "w1:t1", "workspace": "w1"}));
    assert!(e.touches_layout());
    let e = Event::decode(json!({"kind": "tab.moved", "tab": "w1:t1", "position": 2}));
    assert!(matches!(e, Event::Layout { .. }));
    let e = Event::decode(json!({"kind": "host.confirm_pending", "id": "c1", "tool": "team_down"}));
    assert!(matches!(e, Event::Host { ref what, .. } if what == "confirm_pending"));
    // operator.* never forces a refetch.
    let e = Event::decode(json!({"kind": "operator.call", "data": {"tool": "x"}}));
    assert!(e.touches_board() && !e.needs_board_refetch());
}

#[tokio::test]
async fn pane_stream_plays_snapshot_then_output() {
    let t = MockTransport::new();
    let snap: jg_bridge::PaneSnapshot = serde_json::from_value(json!({
        "cols": 80, "rows": 24, "alternate_screen": false, "scrollback": "", "screen": "$ "
    }))
    .unwrap();
    t.pane_events(
        "w1:p1",
        vec![
            Ok(PaneEvent::Snapshot(snap)),
            Ok(PaneEvent::Data(b"\x1b[1mhi".to_vec())),
            Ok(PaneEvent::Exit),
        ],
    );
    let r = remote(&t);
    let mut w = r.pane_stream("w1:p1", Some(100)).await.unwrap();
    assert!(matches!(w.next().await, Some(Ok(PaneEvent::Snapshot(s))) if s.cols == 80));
    assert!(matches!(w.next().await, Some(Ok(PaneEvent::Data(_)))));
    assert!(matches!(w.next().await, Some(Ok(PaneEvent::Exit))));
    assert!(w.next().await.is_none());
    assert!(r.pane_stream("w9:p9", None).await.is_err());
}

#[tokio::test]
async fn new_tools_send_their_arguments_and_decode() {
    let t = MockTransport::new();
    t.reply_json(
        "git_status",
        json!({"branch": "main", "detached": false, "ahead": 1, "behind": 0,
               "staged": [{"path": "a.rs", "status": "modified"}], "unstaged": [],
               "untracked": ["n.txt"], "conflicted": []}),
    );
    t.reply_json(
        "host_info",
        json!({"host": "box", "version": "0.48.0", "os": "linux", "arch": "x86_64",
               "uptime_secs": null, "mode": "control"}),
    );
    t.reply_json(
        "files_list",
        json!({"path": "src", "depth": 1, "total": 1, "offset": 0,
               "entries": [{"path": "src/m.ts", "name": "m.ts", "type": "file", "git": " M"}]}),
    );
    t.reply_json(
        "layout_get",
        json!({"tab": "w1:t1", "panes": ["w1:p1"], "root": {"pane": "w1:p1"}}),
    );
    t.reply("pane_read", "\x1b[31mred");
    t.fail("grep", || Error::Tool {
        tool: "grep".into(),
        message: "unknown tool: grep".into(),
        code: None,
        detail: None,
    });
    let r = remote(&t);
    let s = r.git_status().await.unwrap();
    assert_eq!((s.branch.as_deref(), s.staged.len(), s.untracked.len()), (Some("main"), 1, 1));
    let h = r.host_info().await.unwrap();
    assert_eq!((h.version.as_str(), h.uptime_secs), ("0.48.0", None));
    let f = r.files_list(Some("src"), Some(1), None, None, false).await.unwrap();
    assert_eq!(f.entries[0].r#type, "file");
    assert_eq!(t.calls_of("files_list")[0]["project"], "app");
    let l = r.layout_get("w1:t1").await;
    assert!(l.is_ok(), "{l:?}");
    let how = jg_bridge::PaneRead {
        lines: Some(50),
        offset: Some(100),
        ansi: true,
        ..Default::default()
    };
    assert_eq!(r.pane_read_with("w1:p1", &how).await.unwrap(), "\x1b[31mred");
    let a = &t.calls_of("pane_read")[0];
    assert_eq!((a["ansi"].as_bool(), a["offset"].as_u64()), (Some(true), Some(100)));
    // A 0.47 host: unknown tool means "hide the feature".
    assert!(is_unsupported(&r.grep("x", None, true, false, None).await.unwrap_err()));
    assert!(!is_unsupported(&Error::Closed("x".into())));
}

#[test]
fn key_names() {
    for k in ["enter", "ctrl+c", "shift+tab", "f5", "ctrl+alt+x", "a", "plus"] {
        assert!(is_valid_key(k), "{k}");
    }
    // `meta+x` and `return` are host aliases (alt+x, enter) since 0.49's check.
    for k in ["meta+x", "return"] {
        assert!(is_valid_key(k), "{k}");
    }
    for k in ["", "ctrl+", "f13", "home"] {
        assert!(!is_valid_key(k), "{k}");
    }
}

#[test]
fn the_grant_is_reported_by_the_transport() {
    let t = MockTransport::new();
    assert!(jg_bridge::Transport::grant(&t).is_none());
    t.set_grant(Some(
        serde_json::from_value(json!({"mode": "full", "session": "main"})).unwrap(),
    ));
    assert_eq!(jg_bridge::Transport::grant(&t).unwrap().mode, Mode::Full);
}

#[test]
fn old_lite_fallbacks_migrate_into_machines_json_once() {
    let dir = tempfile::tempdir().unwrap();
    let (tunnel, app) = (dir.path().join("tunnel"), dir.path().join("app"));
    std::fs::create_dir_all(&app).unwrap();
    let host = "b".repeat(64);
    let m = jg_bridge::Machine {
        name: "work".into(),
        id: format!("work-{host}"),
        ticket: "jgt1xyz".into(),
        mode: Mode::Control,
        added: 1,
        expires: None,
        transport: "iroh".into(),
        lite: Vec::new(),
    };
    jg_bridge::jonggrang_sdk::FileStore::new(&tunnel)
        .save_machine(&m)
        .unwrap();
    std::fs::write(
        app.join("lite-fallbacks.json"),
        json!({"fallbacks": {m.id.clone(): ["192.168.1.9"], "gone": ["10.0.0.1"]}}).to_string(),
    )
    .unwrap();
    let b = Bridge::open(&tunnel, &app, "test").unwrap();
    assert_eq!(b.machine("work").unwrap().lite, vec!["192.168.1.9".to_string()]);
    assert_eq!(b.machines().unwrap()[0].lite_fallback.len(), 1);
    assert!(!app.join("lite-fallbacks.json").exists());
    assert!(app.join("lite-fallbacks.json.migrated").exists());
    // Reopening does not migrate again.
    Bridge::open(&tunnel, &app, "test").unwrap();
    assert_eq!(b.machine("work").unwrap().lite.len(), 1);
}

#[tokio::test]
async fn pending_confirms_seed_from_events_history_unscoped() {
    let t = MockTransport::new();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    t.reply_json(
        "events_history",
        json!({"events": [
            {"kind": "host.confirm_pending", "id": "c1", "tool": "pane_send", "why": "shell",
             "pane": "w1:p3", "client": "phone", "secs": 600, "at_ms": now},
            {"kind": "host.confirm_pending", "id": "c2", "tool": "git_commit", "secs": 600, "at_ms": now},
            {"kind": "host.confirm_resolved", "id": "c2", "outcome": "confirmed", "at_ms": now}
        ]}),
    );
    let r = remote(&t);
    let p = r.pending_confirms().await.unwrap();
    assert_eq!(p.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["c1"]);
    let a = &t.calls_of("events_history")[0];
    assert_eq!(a["kinds"], json!(["host.confirm_pending", "host.confirm_resolved"]));
    // The host's kinds filter (jg-mcp operator_events.rs Filter::wants)
    // matches whole dot segments, not string prefixes: every kind the
    // reducer reads must pass it, or the seed comes back empty.
    let wants = |kind: &str| {
        a["kinds"].as_array().unwrap().iter().filter_map(|k| k.as_str()).any(|k| {
            kind == k || kind.starts_with(&format!("{k}."))
        })
    };
    assert!(wants("host.confirm_pending") && wants("host.confirm_resolved"));
    assert!(!wants("host.notify"));
    assert_eq!(a["n"], 500);
    // Unscoped like the event loop, even on a project-scoped handle.
    assert!(a.get("project").is_none(), "{a}");

    // A host before 0.48: unknown tool, which the app treats as "none".
    let old = MockTransport::new();
    old.fail("events_history", || Error::Tool {
        tool: "events_history".into(),
        message: "unknown tool: events_history".into(),
        code: Some("unknown_tool".into()),
        detail: None,
    });
    assert!(is_unsupported(&remote(&old).pending_confirms().await.unwrap_err()));
}
