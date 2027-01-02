//! Manual E2E for 0.51 cross-session panes against a local `jonggrang mcp
//! --operator` (its own session, never switched): for each project root,
//! find its lead the way the store does (team_status {project}: bare pane,
//! qualified with the project's session from projects_list), check the
//! qualified id is in `pane_list {all_sessions}`, and read its pane and its
//! transcript. Prints one line per check; exits 1 when one fails.
//!
//! ```text
//! cargo run --example sessions_probe -- <project-root> [<project-root> …]
//! ```
//!
//! `PROBE_PROMPT=1` first prompts each lead (agent_prompt, waiting for the
//! reply) to answer with its project's folder name, so each transcript has
//! text of its own to tell apart.

use std::sync::Arc;

use jg_bridge::{find_jonggrang, Remote, StdioCommand, StdioTransport};
use serde_json::{json, Value};

#[tokio::main]
async fn main() {
    let roots: Vec<String> = std::env::args().skip(1).collect();
    if roots.is_empty() {
        eprintln!("usage: sessions_probe <project-root> [<project-root> …]");
        std::process::exit(2);
    }
    let bin = find_jonggrang(None).expect("jonggrang on PATH");
    let t = StdioTransport::open(StdioCommand::local(&bin), "sessions-probe")
        .await
        .expect("operator");
    let r = Remote::new(Arc::new(t));
    let mut ok = true;
    let mut check = |what: &str, pass: bool, detail: String| {
        println!("{} {what}: {detail}", if pass { "PASS" } else { "FAIL" });
        ok &= pass;
    };

    let own = r
        .call("projects_list", json!({}))
        .await
        .expect("projects_list");
    let own_session = own["session"].as_str().unwrap_or("?").to_owned();
    check(
        "pane_sessions (all_sessions in pane_list's schema)",
        r.pane_sessions().await.unwrap_or(false),
        String::new(),
    );
    let panes = serde_json::to_value(r.panes().await.expect("panes")).unwrap();
    let list = panes["panes"].as_array().cloned().unwrap_or_default();
    let qids: Vec<String> = list
        .iter()
        .filter_map(|p| p["qualified_id"].as_str().map(str::to_owned))
        .collect();
    println!(
        "operator session: {own_session}; {} panes in {} sessions",
        qids.len(),
        {
            let mut s: Vec<&str> = list.iter().filter_map(|p| p["session"].as_str()).collect();
            s.sort();
            s.dedup();
            s.len()
        }
    );

    for root in &roots {
        let proj = own["projects"]
            .as_array()
            .and_then(|ps| {
                ps.iter()
                    .find(|p| p["path"].as_str() == Some(root.as_str()))
            })
            .cloned();
        let Some(proj) = proj else {
            check(root, false, "not in projects_list".into());
            continue;
        };
        let session = proj["session"].as_str().unwrap_or_default().to_owned();
        check(
            &format!("{root}: another session than the operator's"),
            session != own_session,
            session.clone(),
        );
        let rp = r.with_project(root.clone());
        let board = rp
            .call("team_status", json!({}))
            .await
            .expect("team_status");
        let lead = board["agents"]
            .as_array()
            .and_then(|a| a.iter().find(|a| a["role"] == "lead"))
            .cloned()
            .unwrap_or(Value::Null);
        let bare = lead["pane"].as_str().unwrap_or_default();
        let qid = if bare.contains('/') {
            bare.to_owned()
        } else {
            format!("{session}/{bare}")
        };
        check(
            &format!("{root}: lead pane in pane_list {{all_sessions}}"),
            qids.contains(&qid),
            qid.clone(),
        );
        let screen = rp
            .pane_read(&qid, Some(60), true)
            .await
            .unwrap_or_else(|e| format!("error: {e}"));
        let name = root.rsplit('/').next().unwrap_or(root);
        if std::env::var_os("PROBE_SHOW").is_some() {
            println!("--- {qid} screen ---\n{screen}\n---");
        }
        let others: Vec<&str> = roots
            .iter()
            .filter(|x| *x != root)
            .map(|x| x.rsplit('/').next().unwrap_or(x))
            .collect();
        check(
            &format!("{root}: pane_read shows this project's lead, no other's"),
            !screen.starts_with("error") && !others.iter().any(|o| screen.contains(o)),
            format!(
                "{} chars, mentions {name}: {}",
                screen.len(),
                screen.contains(name)
            ),
        );
        let agent = lead["name"].as_str().unwrap_or("lead");
        if std::env::var_os("PROBE_PROMPT").is_some() {
            let text = format!("Reply with exactly this word and nothing else, no tools: {name}");
            let sent = rp.agent_prompt(agent, &text, Some(180)).await;
            check(
                &format!("{root}: agent_prompt"),
                sent.is_ok(),
                sent.err().map(|e| e.to_string()).unwrap_or_default(),
            );
        }
        match rp.agent_transcript(agent, None, Some(50)).await {
            Ok(page) => {
                let v = serde_json::to_value(page).unwrap();
                let text = v.to_string();
                let want = std::env::var_os("PROBE_PROMPT").is_none() || text.contains(name);
                check(
                    &format!("{root}: agent_transcript is this project's"),
                    want && !others.iter().any(|o| text.contains(o)),
                    format!(
                        "supported {}, {} events",
                        v["supported"],
                        v["events"].as_array().map_or(0, Vec::len)
                    ),
                );
            }
            Err(e) => check(&format!("{root}: agent_transcript"), false, e.to_string()),
        }
    }
    let after = r
        .call("projects_list", json!({}))
        .await
        .expect("projects_list");
    check(
        "operator session unchanged (no session switch)",
        after["session"].as_str() == Some(own_session.as_str()),
        own_session,
    );
    r.close().await;
    std::process::exit(if ok { 0 } else { 1 });
}
