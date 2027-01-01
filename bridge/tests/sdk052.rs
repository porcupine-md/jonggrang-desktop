//! 0.52 additions: the stdio operator answers concurrently, pushes events
//! (`events/subscribe`) and streams panes (`pane/subscribe`), over the fake
//! operator (`tests/fixtures/fake_operator.py`, `v052` = a 0.52 host, `v051`
//! = 0.51); lease requests and `task_list []` over a mock transport.
#![cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use jg_bridge::{
    decode_pane_output, Error, Event, EventFilter, MockTransport, PaneEvent, Remote, StdioCommand,
    StdioTransport, Transport, TransportKind,
};
use serde_json::{json, Value};

fn fake(words: &[&str]) -> StdioCommand {
    StdioCommand {
        program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
        args: words.iter().map(|s| s.to_string()).collect(),
        kind: TransportKind::Local,
        target: String::new(),
    }
}

async fn open(words: &[&str]) -> StdioTransport {
    StdioTransport::open(fake(words), "sdk052-test").await.unwrap()
}

async fn state(t: &StdioTransport) -> Value {
    serde_json::from_str(&t.call_text("state", json!({})).await.unwrap()).unwrap()
}

#[tokio::test]
async fn a_052_host_runs_events_wait_on_the_one_child_and_cancels_dropped_calls() {
    let t = Arc::new(open(&["v052"]).await);
    assert!(t.concurrent() && t.pushes_events() && t.streams_panes());
    let pid = t.call_text("pid", json!({})).await.unwrap();
    let page = t.call_text("events_wait", json!({})).await.unwrap();
    assert!(page.contains(&format!("c{pid}")), "{page}: not from the main child");
    assert!(!t.has_long_poll_child());

    // A pending long-poll holds nothing up.
    let wait = {
        let t = t.clone();
        tokio::spawn(async move { t.call_text("events_wait", json!({"timeout": 20})).await })
    };
    tokio::time::sleep(Duration::from_millis(100)).await;
    let started = std::time::Instant::now();
    t.call_text("echo", json!({"x": 1})).await.unwrap();
    assert!(started.elapsed() < Duration::from_millis(500));

    // Dropping it tells the host (notifications/cancelled).
    wait.abort();
    let _ = wait.await;
    let mut cancelled = Value::Null;
    for _ in 0..50 {
        cancelled = state(&t).await["cancelled"].clone();
        if cancelled.as_array().is_some_and(|a| !a.is_empty()) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(cancelled.as_array().map(Vec::len), Some(1), "{cancelled}");
}

#[tokio::test]
async fn a_052_host_pushes_events_and_unsubscribes_on_drop() {
    let t = Arc::new(open(&["v052"]).await);
    let r = Remote::new(t.clone()).with_project("/p");
    let mut sub = r.subscribe(EventFilter::default(), None);
    let b = tokio::time::timeout(Duration::from_secs(5), sub.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert!(!b.reset);
    assert_eq!(b.cursor, "c2");
    assert_eq!(b.events.len(), 1);
    assert!(matches!(&b.events[0], Event::Ledger(l) if l.kind == "task.done"), "{:?}", b.events);
    assert_eq!(sub.cursor().as_deref(), Some("c2"));
    drop(sub);
    let mut unsub = Value::Null;
    for _ in 0..50 {
        unsub = state(&t).await["unsubscribed"].clone();
        if unsub.as_array().is_some_and(|a| !a.is_empty()) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(unsub.as_array().map(Vec::len), Some(1), "{unsub}");

    // A cursor the host does not know: a reset batch first.
    let mut sub = r.subscribe(EventFilter::default(), Some("stale".into()));
    let b = tokio::time::timeout(Duration::from_secs(5), sub.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert!(b.reset);
    assert_eq!(b.cursor, "c1");
}

async fn watch_all(r: &Remote, pane: &str) -> Vec<PaneEvent> {
    let mut w = r.pane_stream(pane, Some(100)).await.unwrap();
    let mut evs = Vec::new();
    while let Some(ev) = tokio::time::timeout(Duration::from_secs(5), w.next()).await.unwrap() {
        evs.push(ev.unwrap());
    }
    evs
}

#[tokio::test]
async fn a_052_host_streams_panes_over_stdio() {
    let r = Remote::new(Arc::new(open(&["v052"]).await));
    for pane in ["w1:p1", "early"] {
        let evs = watch_all(&r, pane).await;
        assert_eq!(evs.len(), 3, "{pane}: {evs:?}");
        assert!(matches!(&evs[0], PaneEvent::Snapshot(s) if s.cols == 80), "{evs:?}");
        assert_eq!(evs[1], PaneEvent::Data(b"hi".to_vec()));
        assert_eq!(evs[2], PaneEvent::Exit);
    }
}

#[tokio::test]
async fn older_hosts_keep_the_long_poll_child_and_pane_polling() {
    let t = open(&["v051"]).await;
    assert!(!t.concurrent() && !t.pushes_events() && !t.streams_panes());
    t.call_text("events_wait", json!({})).await.unwrap();
    assert!(t.has_long_poll_child());
    let r = Remote::new(Arc::new(t));
    assert!(r.transport().event_feed(Default::default(), None).is_none());
    let e = r.pane_stream("w1:p1", None).await.unwrap_err();
    assert!(matches!(e, Error::VersionMismatch(_)) && jg_bridge::is_unsupported(&e));
}

#[test]
fn pane_output_notifications_decode() {
    let d = |v: Value| decode_pane_output(&v);
    assert_eq!(d(json!({"kind": "data", "b64": "aGk="})).unwrap().unwrap(), PaneEvent::Data(b"hi".to_vec()));
    assert_eq!(d(json!({"kind": "data", "b64": "aGVsbG8"})).unwrap().unwrap(), PaneEvent::Data(b"hello".to_vec()));
    assert_eq!(
        d(json!({"kind": "resize", "cols": 100, "rows": 30})).unwrap().unwrap(),
        PaneEvent::Resize { cols: 100, rows: 30 }
    );
    assert_eq!(d(json!({"kind": "lagged"})).unwrap().unwrap(), PaneEvent::Lagged);
    assert!(matches!(d(json!({"kind": "error", "message": "boom"})).unwrap(), Err(Error::Refused(m)) if m == "boom"));
    assert!(d(json!({"kind": "data", "b64": "!!"})).unwrap().is_err());
    assert!(d(json!({"kind": "future"})).is_none());
}

#[tokio::test]
async fn lease_requests_release_and_keep_carry_the_project() {
    let mock = MockTransport::new();
    mock.reply_json(
        "lease_requests",
        json!({"project": "/p", "requests": [{"id": 3, "task": "t1", "glob": "src/**",
               "holder": "worker-1", "requester": "worker-2", "reason": "need it", "at": 5}]}),
    );
    mock.reply_json("lease_release", json!({"released": true}));
    mock.reply_json("lease_keep", json!({"kept": true}));
    let r = Remote::new(Arc::new(mock.clone())).with_project("/p");
    let q = r.lease_requests().await.unwrap();
    assert_eq!(q.requests.len(), 1);
    assert_eq!(serde_json::to_value(&q).unwrap()["requests"][0]["requester"], "worker-2");
    r.lease_release("t1", "src/**", false).await.unwrap();
    r.lease_release("t1", "src/**", true).await.unwrap();
    r.lease_keep(3, "still editing").await.unwrap();
    let rel = mock.calls_of("lease_release");
    assert_eq!(rel[0], json!({"project": "/p", "task": "t1", "glob": "src/**"}));
    assert_eq!(rel[1]["commit"], true);
    assert_eq!(mock.calls_of("lease_keep")[0], json!({"project": "/p", "request_id": 3, "reason": "still editing"}));
    assert_eq!(mock.calls_of("lease_requests")[0], json!({"project": "/p"}));
}

#[tokio::test]
async fn task_list_is_empty_from_both_answers() {
    for text in ["[]", "no tasks"] {
        let mock = MockTransport::new();
        mock.reply("task_list", text);
        assert!(Remote::new(Arc::new(mock)).task_list(None).await.unwrap().is_empty(), "{text}");
    }
}

#[tokio::test]
async fn task_detail_keeps_commit_and_gate() {
    let mock = MockTransport::new();
    mock.reply_json(
        "task_get",
        json!({"id": "t1", "title": "x", "status": "done", "commit": "abc1234",
               "gate": {"passed": false, "at": 9, "summary": "1 failed"}}),
    );
    let r = Remote::new(Arc::new(mock));
    let d = serde_json::to_value(r.task_get("t1").await.unwrap()).unwrap();
    assert_eq!(d["commit"], "abc1234");
    assert_eq!(d["gate"]["summary"], "1 failed");
}
