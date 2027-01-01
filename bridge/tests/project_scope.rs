//! Every project-scoped operator call names the Remote's project.
//!
//! On a host with several projects in scope a call without `project` is
//! refused (`project_ambiguous`): `agent_prompt` never reached the agent.
//! The fixture is the 0.49 host's real `tools/list`.

use std::collections::BTreeSet;
use std::sync::Arc;

use jg_bridge::{takes_project, MockTransport, Remote, PROJECT_TOOLS};
use serde_json::{json, Value};

fn host_tools() -> Vec<(String, bool)> {
    let text = include_str!("fixtures/tools_list_049.json");
    let v: Value = serde_json::from_str(text).unwrap();
    v["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| {
            let has = t["inputSchema"]["properties"].get("project").is_some();
            (t["name"].as_str().unwrap().to_owned(), has)
        })
        .collect()
}

#[test]
fn project_tools_match_the_host_schemas() {
    let host = host_tools();
    let mut want: BTreeSet<String> = host.iter().filter(|(_, p)| *p).map(|(n, _)| n.clone()).collect();
    // Tools newer than the 0.49 fixture, and arguments added since (0.51's
    // pane tools), as the SDK's table lists them; pane_list is left out on
    // purpose (with `project` it lists only that project's session).
    for t in jg_bridge::api::TOOLS {
        if t.args.contains(&"project") && t.name != "pane_list" {
            want.insert(t.name.to_owned());
        }
    }
    let have: BTreeSet<String> = PROJECT_TOOLS.iter().map(|s| s.to_string()).collect();
    assert_eq!(have, want);
    assert!(takes_project("agent_prompt"));
    assert!(takes_project("pane_send"));
    assert!(!takes_project("pane_list"));
}

#[tokio::test]
async fn every_tool_whose_schema_has_project_gets_it() {
    let tools = host_tools();
    assert!(tools.len() > 50, "fixture has the whole tools/list");
    let mock = MockTransport::new();
    let r = Remote::new(Arc::new(mock.clone())).with_project("jg-uji");
    for (name, _) in &tools {
        let _ = r.call(name, json!({})).await;
    }
    for (name, has) in &tools {
        let calls = mock.calls_of(name);
        assert_eq!(calls.len(), 1, "{name}");
        let got = calls[0].get("project").cloned();
        // 0.51 added `project` to the pane tools (not pane_list).
        // 0.53 added it to the candi tools (workspace_*, tab_*, layout_get, notify …).
        let has = *has
            || (name.starts_with("pane_") && name != "pane_list")
            || name == "split_resize"
            || jg_bridge::api::TOOLS.iter().any(|t| t.name == name && t.args.contains(&"project") && t.name != "pane_list");
        if has {
            assert_eq!(got, Some(json!("jg-uji")), "{name} must carry the project");
        } else {
            assert_eq!(got, None, "{name} takes no project");
        }
    }
}

#[tokio::test]
async fn an_explicit_project_wins_and_unscoped_sends_none() {
    let mock = MockTransport::new();
    let r = Remote::new(Arc::new(mock.clone())).with_project("jg-uji");
    let _ = r.call("team_status", json!({"project": "other"})).await;
    let _ = r.unscoped().call("team_status", json!({})).await;
    let calls = mock.calls_of("team_status");
    assert_eq!(calls[0]["project"], "other");
    assert!(calls[1].get("project").is_none());
}

#[tokio::test]
async fn typed_calls_carry_the_project() {
    let mock = MockTransport::new();
    let r = Remote::new(Arc::new(mock.clone())).with_project("jg-uji");
    let _ = r.agent_prompt("lead", "hello", None).await;
    let _ = r.agent_stop("worker-1").await;
    let _ = r.agent_restart("worker-1").await;
    let _ = r.team_status().await;
    let _ = r.task_list(None).await;
    let _ = r.task_get("t1").await;
    let _ = r.task_retry("t1").await;
    let _ = r.review_approve("t1", None).await;
    let _ = r.review_reject("t1", "no").await;
    let _ = r.diff(None, None).await;
    let _ = r.files_read("README.md", None).await;
    let _ = r.memory_search(Some("x"), None, None).await;
    let _ = r.memory_get("m1").await;
    let _ = r.review_list().await;
    let _ = r.gate_log("t1", None).await;
    let _ = r.git_status().await;
    let _ = r.git_log(None, None, None).await;
    let _ = r.git_commit("msg").await;
    let _ = r.files_list(None, None, None, None, false).await;
    // 0.51: pane tools carry it too (a bare id is the project's session's pane);
    // pane_list never does (it would list only that session).
    let _ = r.pane_send("w1:p1", "hi", true).await;
    let _ = r.pane_keys("w1:p1", &["enter"]).await;
    let _ = r.pane_list(None).await;
    let calls = mock.calls();
    assert!(calls.len() >= 20);
    for (tool, args) in calls {
        if takes_project(&tool) {
            assert_eq!(args["project"], "jg-uji", "{tool}: {args}");
        } else {
            assert!(args.get("project").is_none(), "{tool}: {args}");
        }
    }
}
