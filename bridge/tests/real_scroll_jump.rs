//! The scroll jump against a real local host (jonggrang 0.53: candi harvests
//! an idle full-screen agent's history by wheel-scrolling it on a plain-text
//! `pane_read {lines}`). Start a throwaway team of idle pi agents with a candi
//! TUI attached, then:
//!
//! `JG_REAL_SESSION=<session> JG_REAL_ROOT=<project> [JG_REAL_SECS=120]
//! [JG_REAL_BEFORE=20] cargo test --locked --test real_scroll_jump --
//! --ignored --nocapture`
//!
//! Counts the bytes each agent pane writes (its `pane/subscribe` stream,
//! which never scrolls or resizes) while idle with no reads, then while old
//! style plain reads go out (`JG_REAL_BEFORE` s, 0 to skip: the jump), then
//! for `JG_REAL_SECS` s of the reads the app makes now through
//! [`Remote::pane_read`] (the 4 Hz poll fallback with `lines`, the 1 Hz
//! scrollback parse and the screen read). The last must stay at the idle level.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use jg_bridge::{find_jonggrang, PaneEvent, Remote, StdioCommand, StdioTransport};
use serde_json::json;

fn env_secs(k: &str, d: u64) -> u64 {
    std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d)
}

fn total(c: &[Arc<AtomicU64>]) -> Vec<u64> {
    c.iter().map(|a| a.load(Ordering::Relaxed)).collect()
}

fn delta(a: &[u64], b: &[u64]) -> Vec<u64> {
    a.iter().zip(b).map(|(x, y)| y - x).collect()
}

#[tokio::test]
#[ignore]
async fn app_reads_never_scroll_an_idle_agent() {
    let session = std::env::var("JG_REAL_SESSION").expect("JG_REAL_SESSION: the team's candi session");
    let root = std::env::var("JG_REAL_ROOT").expect("JG_REAL_ROOT: the project");
    let secs = env_secs("JG_REAL_SECS", 120);
    let before = env_secs("JG_REAL_BEFORE", 20);
    let bin = find_jonggrang(None).expect("jonggrang on PATH or ~/.local/bin");
    let t = StdioTransport::open(StdioCommand::local(&bin).with_session(Some(&session)), "real-scroll-jump").await.unwrap();
    let r = Remote::new(Arc::new(t)).with_project(&root);
    // The operator's own session only (never `panes()`, which lists every
    // session in scope: the old reads below would jump a real team).
    let panes: Vec<String> = r
        .pane_list(None)
        .await
        .unwrap()
        .panes
        .into_iter()
        .filter(|p| p.agent.is_some() && p.session.as_deref().is_none_or(|s| s == session) && !p.id.contains('/'))
        .map(|p| p.id)
        .collect();
    assert!(!panes.is_empty(), "no agent panes in {session}");
    println!("agent panes: {panes:?}");

    let counts: Vec<Arc<AtomicU64>> = panes.iter().map(|_| Arc::new(AtomicU64::new(0))).collect();
    for (p, c) in panes.iter().zip(&counts) {
        let mut w = r.pane_stream(p, Some(0)).await.unwrap();
        let c = c.clone();
        tokio::spawn(async move {
            while let Some(Ok(ev)) = w.next().await {
                if let PaneEvent::Data(d) = ev {
                    c.fetch_add(d.len() as u64, Ordering::Relaxed);
                }
            }
        });
    }
    tokio::time::sleep(Duration::from_secs(5)).await;

    let t0 = total(&counts);
    tokio::time::sleep(Duration::from_secs(10)).await;
    let idle = delta(&t0, &total(&counts));
    println!("idle, no reads, 10 s: {idle:?} bytes");

    let mut old = vec![0; panes.len()];
    if before > 0 {
        let t1 = total(&counts);
        let end = Instant::now() + Duration::from_secs(before);
        while Instant::now() < end {
            for p in &panes {
                // What the app sent before this fix (and jg-mcp pads to lines + 256).
                let _ = r.call("pane_read", json!({"pane": p, "lines": 40})).await;
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
        old = delta(&t1, &total(&counts));
        println!("old plain pane_read {{lines: 40}} every 2 s, {before} s: {old:?} bytes");
        tokio::time::sleep(Duration::from_secs(10)).await;
    }

    let t2 = total(&counts);
    let start = Instant::now();
    let mut tick = 0u64;
    let mut reads = 0u64;
    while start.elapsed() < Duration::from_secs(secs) {
        for p in &panes {
            r.pane_read(p, Some(400), false).await.unwrap();
            reads += 1;
            if tick % 4 == 0 {
                r.pane_read(p, Some(60), false).await.unwrap();
                r.pane_read(p, None, true).await.unwrap();
                reads += 2;
            }
        }
        tick += 1;
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    tokio::time::sleep(Duration::from_secs(3)).await;
    let now = delta(&t2, &total(&counts));
    println!("app reads now ({reads} pane_read calls), {secs} s: {now:?} bytes");
    let per_s = |b: u64, s: u64| b as f64 / s as f64;
    for (i, p) in panes.iter().enumerate() {
        // The idle rate (a spinner, a clock) plus 1 KB of slack for the window.
        let allowed = per_s(idle[i], 10) * (secs + 3) as f64 + 1024.0;
        assert!((now[i] as f64) <= allowed, "{p}: {} bytes while the app read it (idle allows {allowed:.0})", now[i]);
        if before > 0 {
            println!("{p}: old reads {} B, app reads {} B", old[i], now[i]);
        }
    }
    r.close().await;
}
