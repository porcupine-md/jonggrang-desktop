//! Stop (esc) against a real local host with teams in two candi sessions:
//! `JG_REAL_OWN=<session> JG_REAL_ROOTS=<rootA>,<rootB> cargo test --test
//! real_interrupt -- --ignored --nocapture`. The operator runs in session
//! `JG_REAL_OWN` (as the app does with a saved machine session); each
//! project's lead must be interrupted in its own session (API_GAPS 48).

use std::sync::Arc;

use jg_bridge::{find_jonggrang, Remote, StdioCommand, StdioTransport};

#[tokio::test]
#[ignore]
async fn stop_reaches_each_projects_lead_in_its_own_session() {
    let own = std::env::var("JG_REAL_OWN").expect("JG_REAL_OWN: the operator's session");
    let roots = std::env::var("JG_REAL_ROOTS").expect("JG_REAL_ROOTS: rootA,rootB");
    let bin = find_jonggrang(None).expect("jonggrang on PATH or ~/.local/bin");
    let cmd = StdioCommand::local(&bin).with_session(Some(&own));
    let t = StdioTransport::open(cmd, "real-interrupt").await.unwrap();
    let r = Remote::new(Arc::new(t));
    assert!(r.pane_sessions().await.unwrap(), "needs a 0.51 host");
    for root in roots.split(',') {
        let p = r.with_project(root);
        let lead = p.team_status().await.unwrap().agents.into_iter().find(|a| a.role.as_deref() == Some("lead")).expect("a lead");
        let v = p.interrupt_agent(&lead.name, None).await.unwrap_or_else(|e| panic!("{root}: {e}"));
        println!("{root}: {v}");
        assert_eq!(v["interrupted"], true);
        // What the host's own tool does from here (for API_GAPS 48).
        match p.agent_interrupt(&lead.name).await {
            Ok(v) => println!("  host agent_interrupt: {v}"),
            Err(e) => println!("  host agent_interrupt: error {e}"),
        }
    }
}
