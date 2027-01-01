//! 0.51 additions: panes across candi sessions (`pane_list {all_sessions}`,
//! `session` / `qualified_id` on panes, pane tools taking a qualified id or
//! `project`), over a mock transport and over the fake operator
//! (`tests/fixtures/fake_operator.py`, `v051` = a 0.51 host, `v050` = 0.50).

use std::sync::Arc;

use jg_bridge::{pane_sessions_in, EventFilter, MockTransport, Remote};
use serde_json::{json, Value};

fn pane_list_def(all_sessions: bool) -> Value {
    let mut props = json!({"workspace": {"type": "string"}});
    if all_sessions {
        props["all_sessions"] = json!({"type": "boolean"});
        props["session"] = json!({"type": "string"});
        props["project"] = json!({"type": "string"});
    }
    json!({"name": "pane_list", "inputSchema": {"type": "object", "properties": props}})
}

fn panes_051() -> Value {
    json!({"panes": [
        {"id": "w1:p1", "session": "main", "qualified_id": "main/w1:p1", "workspace": "w1", "kind": "agent"},
        {"id": "ign/w1:p1", "session": "ign", "qualified_id": "ign/w1:p1", "workspace": "w1", "kind": "agent"}
    ], "unreachable": [{"session": "old", "error": "candi is not running"}]})
}

#[test]
fn pane_sessions_come_from_the_pane_list_schema() {
    assert!(pane_sessions_in(&[json!({"name": "team_status"}), pane_list_def(true)]));
    assert!(!pane_sessions_in(&[pane_list_def(false)]));
    assert!(!pane_sessions_in(&[json!({"name": "pane_list"})]));
    assert!(!pane_sessions_in(&[]));
}

#[tokio::test]
async fn a_051_host_lists_every_session_and_takes_qualified_ids() {
    let mock = MockTransport::new();
    mock.set_tool_defs(vec![json!({"name": "agent_transcript"}), pane_list_def(true)]);
    mock.reply_json("pane_list", panes_051());
    mock.reply("pane_read", "hi");
    mock.reply("pane_keys", "(ok)");
    let r = Remote::new(Arc::new(mock.clone())).with_project("/home/u/lapis");

    assert!(r.pane_sessions().await.unwrap());
    let f = r.features().await.unwrap();
    assert!(f.pane_sessions && f.transcript);

    let list = r.panes().await.unwrap();
    assert_eq!(list.panes.len(), 2);
    assert_eq!(list.panes[1].session.as_deref(), Some("ign"));
    assert_eq!(list.panes[1].qualified_id.as_deref(), Some("ign/w1:p1"));
    assert_eq!(list.unreachable[0]["session"], "old");
    // all_sessions never goes with project (the host refuses the pair).
    let call = &mock.calls_of("pane_list")[0];
    assert_eq!(call, &json!({"all_sessions": true}));

    // The snapshot lists every session too.
    r.snapshot().await.unwrap();
    assert_eq!(mock.calls_of("pane_list")[1], json!({"all_sessions": true}));

    // Pane tools: the qualified id as it is, plus the scoped project.
    r.pane_read("ign/w1:p1", None, true).await.unwrap();
    r.pane_keys("ign/w1:p1", &["esc"]).await.unwrap();
    assert_eq!(
        mock.calls_of("pane_read")[0],
        json!({"pane": "ign/w1:p1", "screen": true, "project": "/home/u/lapis"})
    );
    assert_eq!(mock.calls_of("pane_keys")[0]["pane"], "ign/w1:p1");
    assert_eq!(mock.calls_of("pane_keys")[0]["project"], "/home/u/lapis");
    // tools/list is read once per connection (clones share it).
    let _ = r.unscoped().pane_sessions().await.unwrap();
}

#[tokio::test]
async fn a_050_host_gets_the_own_session_list() {
    let mock = MockTransport::new();
    mock.set_tools(&["agent_transcript", "pane_list", "pane_read"]);
    mock.reply_json("pane_list", json!({"panes": [{"id": "w1:p1", "workspace": "w1"}]}));
    let r = Remote::new(Arc::new(mock.clone())).with_project("app");
    assert!(!r.pane_sessions().await.unwrap());
    assert!(!r.features().await.unwrap().pane_sessions);
    let list = r.panes().await.unwrap();
    assert_eq!(list.panes[0].id, "w1:p1");
    assert_eq!(list.panes[0].qualified_id, None);
    assert!(list.unreachable.is_empty());
    assert_eq!(mock.calls_of("pane_list")[0], json!({}));
}

#[tokio::test]
async fn events_can_watch_another_session() {
    let mock = MockTransport::new();
    mock.reply_json("events_wait", json!({"cursor": "c1", "events": []}));
    let r = Remote::new(Arc::new(mock.clone()));
    let f = EventFilter { session: Some("ign".into()), ..Default::default() };
    r.poll_events(&f, None).await.unwrap();
    assert_eq!(mock.calls_of("events_wait")[0]["session"], "ign");
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
mod stdio {
    use std::path::PathBuf;
    use std::sync::Arc;

    use jg_bridge::{Remote, StdioCommand, StdioTransport, TransportKind};
    use serde_json::{json, Value};

    async fn remote(words: &[&str]) -> Remote {
        let cmd = StdioCommand {
            program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
            args: words.iter().map(|s| s.to_string()).collect(),
            kind: TransportKind::Local,
            target: String::new(),
        };
        let t = StdioTransport::open(cmd, "sdk051-test").await.unwrap();
        Remote::new(Arc::new(t)).with_project("/p")
    }

    #[tokio::test]
    async fn a_051_host() {
        let r = remote(&["mcp", "--operator", "v051"]).await;
        assert!(r.features().await.unwrap().pane_sessions);
        let list = r.panes().await.unwrap();
        let ids: Vec<_> = list.panes.iter().map(|p| p.qualified_id.clone().unwrap()).collect();
        assert_eq!(ids, vec!["s/w1:p1", "jg-api/w1:p1"]);
        assert_eq!(list.unreachable.len(), 1);
        // The own-session list stays unscoped: no project, no all_sessions.
        assert_eq!(r.pane_list(None).await.unwrap().panes.len(), 1);
        let echo: Value =
            serde_json::from_str(&r.pane_read("jg-api/w1:p1", Some(5), false).await.unwrap()).unwrap();
        assert_eq!(echo, json!({"pane": "jg-api/w1:p1", "lines": 5, "project": "/p"}));
        r.close().await;
    }

    #[tokio::test]
    async fn a_050_host() {
        let r = remote(&["mcp", "--operator", "v050"]).await;
        let f = r.features().await.unwrap();
        assert!(f.transcript && !f.pane_sessions);
        let list = r.panes().await.unwrap();
        assert_eq!(list.panes.len(), 1);
        assert_eq!(list.panes[0].id, "w1:p1");
        assert_eq!(list.panes[0].session, None);
        r.close().await;
    }
}
