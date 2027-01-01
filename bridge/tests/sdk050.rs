//! 0.50 additions: agent transcript, agent state, the host prompt queue,
//! interrupt and harness status, over a mock transport and over the fake
//! operator (`tests/fixtures/fake_operator.py`, `v050` = a 0.50 host).

use std::sync::Arc;

use jg_bridge::api::{BoardStatus, TOOLS};
use jg_bridge::{
    apply_agent_state, takes_project, Error, Event, Features, MockTransport, PromptOptions, Remote,
};
use serde_json::json;

#[test]
fn the_new_agent_tools_take_project_as_the_sdk_says() {
    for name in [
        "agent_transcript",
        "agent_prompt_list",
        "agent_prompt_cancel",
        "agent_prompt_send_now",
        "agent_interrupt",
    ] {
        let info = TOOLS.iter().find(|t| t.name == name).expect(name);
        assert!(info.args.contains(&"project"), "{name}");
        assert!(takes_project(name), "{name}");
    }
    // Host-wide: no project.
    let hs = TOOLS.iter().find(|t| t.name == "harness_status").unwrap();
    assert!(!hs.args.contains(&"project"));
    assert!(!takes_project("harness_status"));
}

#[test]
fn features_come_from_tools_list() {
    let old = Features::from_tools(&["agent_prompt", "team_status"]);
    assert_eq!(old, Features::default());
    let new = Features::from_tools(&[
        "agent_transcript",
        "agent_prompt_list",
        "agent_interrupt",
        "harness_status",
    ]);
    assert!(new.transcript && new.agent_state && new.prompt_queue && new.interrupt && new.harness_status);
    // A read-only device lists the read tools only.
    let ro = Features::from_tools(&["agent_transcript", "agent_prompt_list", "harness_status"]);
    assert!(ro.prompt_queue && !ro.interrupt);
}

#[tokio::test]
async fn transcript_is_typed_and_pages_with_the_cursor() {
    let t = MockTransport::new();
    t.reply_json(
        "agent_transcript",
        json!({"agent": "a3", "name": "worker-2", "harness": "claude", "supported": true,
               "events": [
                 {"id": "5.0", "kind": "user", "text": "hi"},
                 {"id": "6.0", "kind": "tool_use", "text": "", "name": "Edit",
                  "input_summary": "src/a.rs"},
                 {"id": "7.0", "kind": "permission_request", "text": "Allow Bash?"}],
               "cursor": "7.0", "last_id": "7.0", "more": true}),
    );
    let r = Remote::new(Arc::new(t.clone())).with_project("app");
    let page = r.agent_transcript("worker-2", Some("4.0"), Some(3)).await.unwrap();
    assert!(page.supported && page.more);
    assert_eq!(page.cursor, "7.0");
    assert_eq!(page.events.len(), 3);
    assert_eq!(page.events[1].name.as_deref(), Some("Edit"));
    assert_eq!(page.events[2].kind, "permission_request");
    let call = &t.calls_of("agent_transcript")[0];
    assert_eq!(call["agent"], "worker-2");
    assert_eq!(call["after"], "4.0");
    assert_eq!(call["limit"], 3);
    assert_eq!(call["project"], "app");
}

#[tokio::test]
async fn unsupported_harness_is_not_an_error() {
    let t = MockTransport::new();
    t.reply_json(
        "agent_transcript",
        json!({"agent": "a4", "harness": "pi", "supported": false, "events": [], "cursor": ""}),
    );
    let r = Remote::new(Arc::new(t));
    let page = r.agent_transcript("a4", None, None).await.unwrap();
    assert!(!page.supported);
    assert!(page.events.is_empty());
}

#[tokio::test]
async fn team_status_agents_carry_state_and_context() {
    let t = MockTransport::new();
    t.reply_json(
        "team_status",
        json!({"project": "/p", "tasks": [], "leases": [], "agents": [
            {"id": "a3", "name": "worker-2", "state": "needs_input", "state_since": 1767225600,
             "needs_input": {"text": "Allow cargo test?", "answer_keys": ["1", "2", "3"]},
             "context_tokens": 252000, "context_budget": 1000000},
            {"id": "a4", "name": "worker-3"}]}),
    );
    let r = Remote::new(Arc::new(t));
    let agents = r.agents().await.unwrap();
    let a = &agents[0];
    assert_eq!(a.state.as_deref(), Some("needs_input"));
    assert_eq!(a.state_since, Some(1767225600));
    let ni = a.needs_input.as_ref().unwrap();
    assert_eq!(ni.text.as_deref(), Some("Allow cargo test?"));
    assert_eq!(ni.answer_keys, ["1", "2", "3"]);
    assert_eq!(a.context_tokens, Some(252000));
    assert_eq!(a.context_budget, Some(1000000));
    // A 0.49 host: no state, nothing breaks.
    assert_eq!(agents[1].state, None);
    assert_eq!(agents[1].needs_input, None);
}

#[tokio::test]
async fn prompt_queue_calls() {
    let t = MockTransport::new();
    t.reply_json(
        "agent_prompt",
        json!({"agent": "a3", "queued": true, "queued_id": 7, "position": 2}),
    );
    t.reply_json(
        "agent_prompt_list",
        json!({"project": "/p", "prompts": [
            {"id": 7, "agent": "a3", "name": "worker-2", "sender": "operator", "body": "next",
             "answer": false, "now": false, "interrupt": false, "status": "queued", "position": 2}]}),
    );
    t.reply_json("agent_prompt_cancel", json!({"id": 7, "status": "cancelled"}));
    t.reply_json("agent_prompt_send_now", json!({"id": 7, "now": true}));
    t.reply_json("agent_interrupt", json!({"agent": "a3"}));
    let r = Remote::new(Arc::new(t.clone())).with_project("app");

    let how = PromptOptions { queue: Some(true), answer: Some(false), wait: None };
    let res = r.agent_prompt_with("worker-2", "next", &how).await.unwrap();
    assert!(res.queued);
    assert_eq!(res.queued_id, Some(7));
    assert_eq!(res.position, Some(2));
    let call = &t.calls_of("agent_prompt")[0];
    assert_eq!(call["queue"], true);
    assert_eq!(call["answer"], false);
    assert_eq!(call["project"], "app");
    assert!(call.get("wait").is_none());

    // Without options nothing new goes on the wire: safe for a 0.49 host.
    r.agent_prompt_with("worker-2", "hi", &PromptOptions::default()).await.unwrap();
    let call = &t.calls_of("agent_prompt")[1];
    assert!(call.get("queue").is_none() && call.get("answer").is_none());

    let q = r.agent_prompt_list(Some("worker-2")).await.unwrap();
    assert_eq!(q.prompts[0].id, 7);
    assert_eq!(q.prompts[0].position, 2);
    assert_eq!(t.calls_of("agent_prompt_list")[0]["agent"], "worker-2");

    r.agent_prompt_cancel(7).await.unwrap();
    assert_eq!(t.calls_of("agent_prompt_cancel")[0], json!({"id": 7, "project": "app"}));
    r.agent_prompt_send_now(7, true).await.unwrap();
    assert_eq!(
        t.calls_of("agent_prompt_send_now")[0],
        json!({"id": 7, "interrupt": true, "project": "app"})
    );
    r.agent_prompt_send_now(7, false).await.unwrap();
    assert!(t.calls_of("agent_prompt_send_now")[1].get("interrupt").is_none());
    r.agent_interrupt("worker-2").await.unwrap();
    assert_eq!(t.calls_of("agent_interrupt")[0], json!({"agent": "worker-2", "project": "app"}));
}

#[tokio::test]
async fn interrupt_falls_back_to_esc_on_a_049_host() {
    let t = MockTransport::new();
    t.fail("agent_interrupt", || Error::Tool {
        tool: "agent_interrupt".into(),
        message: "unknown tool: agent_interrupt".into(),
        code: Some("unknown_tool".into()),
        detail: None,
    });
    t.reply("pane_keys", "sent");
    let r = Remote::new(Arc::new(t.clone()));
    r.interrupt_agent("worker-2", Some("w1p2")).await.unwrap();
    let keys = &t.calls_of("pane_keys")[0];
    assert_eq!(keys["pane"], "w1p2");
    assert_eq!(keys["keys"], json!(["esc"]));
    // No pane: the unsupported error comes back.
    let e = r.interrupt_agent("worker-2", None).await.unwrap_err();
    assert!(jg_bridge::is_unsupported(&e));
}

#[tokio::test]
async fn harness_status_and_host_info_path() {
    let t = MockTransport::new();
    t.reply_json(
        "harness_status",
        json!({"harnesses": [
            {"harness": "claude", "installed": true, "path": "/usr/bin/claude",
             "version": "2.1.0", "logged_in": true, "transcript": true},
            {"harness": "pi", "installed": true, "logged_in": "unknown"}]}),
    );
    t.reply_json(
        "host_info",
        json!({"host": "box", "version": "0.50.0", "path": "/home/me/.local/bin/jonggrang",
               "os": "linux", "arch": "x86_64", "harnesses": [{"harness": "claude"}]}),
    );
    let r = Remote::new(Arc::new(t.clone())).with_project("app");
    let hs = r.harness_status().await.unwrap();
    assert_eq!(hs.harnesses[0].logged_in, json!(true));
    assert_eq!(hs.harnesses[1].logged_in, json!("unknown"));
    assert!(t.calls_of("harness_status")[0].get("project").is_none());
    let hi = r.host_info().await.unwrap();
    assert_eq!(hi.path.as_deref(), Some("/home/me/.local/bin/jonggrang"));
    assert!(!hi.harnesses.is_empty());
}

#[test]
fn agent_events_decode_and_patch_the_board() {
    let st = Event::decode(json!({
        "kind": "agent.state", "project": "/p", "seq": 42, "agent": "a3",
        "data": {"state": "needs_input", "from": "working", "since": 1767225600,
                 "detail": {"text": "Allow?", "answer_keys": ["1", "2", "3"]}}}));
    let Event::AgentState { state, from, needs_input, seq, .. } = &st else { panic!("{st:?}") };
    assert_eq!(state.as_deref(), Some("needs_input"));
    assert_eq!(from.as_deref(), Some("working"));
    assert_eq!(*seq, Some(42));
    assert_eq!(needs_input.as_ref().unwrap().answer_keys, ["1", "2", "3"]);
    assert_eq!(st.project(), Some("/p"));
    assert!(st.touches_board() && !st.needs_board_refetch());

    let mut board: BoardStatus = serde_json::from_value(json!({
        "agents": [{"id": "a3", "name": "worker-2", "state": "working"}]})).unwrap();
    assert!(apply_agent_state(&mut board, &st));
    assert_eq!(board.agents[0].state.as_deref(), Some("needs_input"));
    assert_eq!(board.agents[0].state_since, Some(1767225600));
    // Leaving needs_input clears the question (a blocked detail is not one).
    let idle = Event::decode(json!({"kind": "agent.state", "agent": "worker-2",
        "data": {"state": "blocked", "since": 1767225700, "detail": {"text": "gate failed"}}}));
    assert!(apply_agent_state(&mut board, &idle));
    assert_eq!(board.agents[0].state.as_deref(), Some("blocked"));
    assert_eq!(board.agents[0].needs_input, None);
    let stranger = Event::decode(json!({"kind": "agent.state", "agent": "a9", "data": {"state": "idle"}}));
    assert!(!apply_agent_state(&mut board, &stranger));

    let pr = Event::decode(json!({"kind": "agent.prompt", "project": "/p", "agent": "a3",
        "data": {"id": 7, "status": "queued", "position": 2, "body": "next"}}));
    assert!(matches!(pr, Event::AgentPrompt { id: Some(7), position: Some(2), .. }));
    assert!(!pr.touches_board() && !pr.needs_board_refetch());

    let tr = Event::decode(json!({"kind": "agent.transcript", "project": "/p", "agent": "a3",
        "data": {"harness": "claude", "cursor": "120.0", "from": "80.0"}}));
    let Event::AgentTranscript { cursor, from, reset, harness, .. } = &tr else { panic!() };
    assert_eq!(cursor.as_deref(), Some("120.0"));
    assert_eq!(from.as_deref(), Some("80.0"));
    assert_eq!(harness.as_deref(), Some("claude"));
    assert!(!reset);
    assert!(!tr.touches_board() && !tr.needs_board_refetch());
    let rs = Event::decode(json!({"kind": "agent.transcript", "agent": "a3",
        "data": {"harness": "claude", "cursor": "3.0", "reset": true}}));
    assert!(matches!(rs, Event::AgentTranscript { reset: true, .. }));

    // The ledger's own agent events stay ledger events.
    let start = Event::decode(json!({"kind": "agent.start", "agent": "a3", "seq": 1}));
    assert!(matches!(start, Event::Ledger(_)));
}

/// Against the fake operator over stdio: a 0.50 host and a 0.49 one.
#[cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]
mod fake_operator {
    use std::path::PathBuf;
    use std::sync::Arc;

    use jg_bridge::{
        is_unsupported, PromptOptions, Remote, StdioCommand, StdioTransport, TransportKind,
    };

    async fn remote(words: &[&str]) -> Remote {
        let cmd = StdioCommand {
            program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
            args: words.iter().map(|s| s.to_string()).collect(),
            kind: TransportKind::Local,
            target: String::new(),
        };
        let t = StdioTransport::open(cmd, "sdk050-test").await.unwrap();
        Remote::new(Arc::new(t)).with_project("/p")
    }

    #[tokio::test]
    async fn a_050_host() {
        let r = remote(&["mcp", "--operator", "v050"]).await;
        let f = r.features().await.unwrap();
        assert!(f.transcript && f.agent_state && f.prompt_queue && f.interrupt && f.harness_status);

        let p1 = r.agent_transcript("a3", None, Some(2)).await.unwrap();
        assert_eq!(p1.events.len(), 2);
        assert!(p1.more);
        assert_eq!(p1.extra["args"]["project"], "/p");
        let p2 = r.agent_transcript("a3", Some(&p1.cursor), None).await.unwrap();
        assert_eq!(p2.events[0].kind, "tool_result");
        assert_eq!(p2.events[0].ok, Some(true));
        assert!(!p2.more);

        let how = PromptOptions { queue: Some(true), ..Default::default() };
        let q = r.agent_prompt_with("a3", "after this", &how).await.unwrap();
        assert_eq!((q.queued, q.queued_id, q.position), (true, Some(1), Some(1)));
        let list = r.agent_prompt_list(None).await.unwrap();
        assert_eq!(list.prompts.len(), 1);
        r.agent_prompt_send_now(1, true).await.unwrap();
        r.agent_prompt_cancel(1).await.unwrap();
        assert!(r.agent_prompt_list(None).await.unwrap().prompts.is_empty());
        r.interrupt_agent("a3", Some("w1p1")).await.unwrap();

        let hs = r.harness_status().await.unwrap();
        assert_eq!(hs.harnesses.len(), 2);
        assert!(hs.harnesses[0].transcript);
        let hi = r.host_info().await.unwrap();
        assert_eq!(hi.path.as_deref(), Some("/opt/jonggrang/bin/jonggrang"));
        r.close().await;
    }

    #[tokio::test]
    async fn a_049_host_still_works() {
        let r = remote(&["mcp", "--operator"]).await;
        assert_eq!(r.features().await.unwrap(), jg_bridge::Features::default());
        let e = r.agent_transcript("a3", None, None).await.unwrap_err();
        assert!(is_unsupported(&e), "{e}");
        assert!(is_unsupported(&r.harness_status().await.unwrap_err()));
        // The plain prompt still goes through.
        let p = r.agent_prompt_with("a3", "hi", &PromptOptions::default()).await.unwrap();
        assert!(!p.queued);
        assert_eq!(p.extra["args"].get("queue"), None);
        // Interrupt: esc into the pane is the fallback; pane_keys is unknown
        // to this fake, so it fails, but as pane_keys (it was tried).
        let e = r.interrupt_agent("a3", Some("w1p1")).await.unwrap_err();
        assert!(e.to_string().contains("pane_keys"), "{e}");
        let hi = r.host_info().await.unwrap();
        assert_eq!(hi.path, None);
        r.close().await;
    }
}
