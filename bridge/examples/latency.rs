//! Manual check against a real host: does a pending `events_wait` long-poll
//! hold up other calls on the same operator stream?
//!
//! ```text
//! cargo run --example latency -- <machine> [project]
//! ```
//!
//! Times `projects_list` alone, then again while an `events_wait` is pending.

use std::time::Instant;

use jg_bridge::{Bridge, ConnectOptions, EventFilter, Result};

#[tokio::main]
async fn main() {
    if let Err(e) = run().await {
        eprintln!("latency: {e}");
        std::process::exit(1);
    }
}

async fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(machine) = args.first() else {
        eprintln!("usage: latency <machine> [project]");
        std::process::exit(2)
    };
    let bridge = Bridge::open_default("jg-bridge-latency")?;
    let conn = bridge.connection(
        machine,
        ConnectOptions {
            project: args.get(1).cloned(),
            ..Default::default()
        },
    )?;
    let remote = conn.wait_online().await?;

    let t = Instant::now();
    remote.projects_list().await?;
    println!("projects_list alone: {:?}", t.elapsed());

    let poller = remote.clone();
    let wait = tokio::spawn(async move {
        let t = Instant::now();
        let r = poller.poll_events(&EventFilter::default(), None).await;
        (t.elapsed(), r.map(|b| b.reset))
    });
    let mut cursor = None;
    // First poll returns a reset at once; poll again from its cursor to block.
    let (_, first) = wait.await.expect("join");
    if let Ok(_) = first {
        cursor = Some(remote.poll_events(&EventFilter::default(), None).await?.cursor);
    }
    let poller = remote.clone();
    let c = cursor.clone();
    let wait = tokio::spawn(async move {
        let t = Instant::now();
        let r = poller.poll_events(&EventFilter::default(), c.as_deref()).await;
        (t.elapsed(), r.map(|b| b.events.len()))
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let t = Instant::now();
    remote.projects_list().await?;
    println!("projects_list during events_wait: {:?}", t.elapsed());
    let (d, r) = wait.await.expect("join");
    println!("events_wait returned after {d:?}: {r:?}");
    conn.stop();
    Ok(())
}
