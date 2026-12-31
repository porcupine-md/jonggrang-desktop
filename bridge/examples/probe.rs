//! Manual test against a host running `jonggrang tunnel up`: pair, or
//! connect, print a JSON snapshot, then stream events as JSON lines.
//!
//! ```text
//! cargo run --example probe -- pair <ticket> <code> [label]
//! cargo run --example probe -- pair-uri '<jonggrang://pair?…>' [label]
//! cargo run --example probe -- pair-lite <addr> <host-id> <code> [label]
//! cargo run --example probe -- machines
//! cargo run --example probe -- <machine> [project] [--once]
//! ```
//!
//! Uses jonggrang's own tunnel dir (the same device as `jonggrang tunnel
//! join`); `JG_BRIDGE_DIR=<dir>` keeps a separate device in `<dir>/tunnel`
//! and `<dir>/app` instead.

use jg_bridge::{Bridge, ConnState, ConnectOptions, EventFilter, Result};

const NAME: &str = "jg-bridge-probe";

#[tokio::main]
async fn main() {
    if let Err(e) = run().await {
        eprintln!("probe: {e}");
        std::process::exit(1);
    }
}

fn usage() -> ! {
    eprintln!(
        "usage: probe pair <ticket> <code> [label]\n       \
         probe pair-uri <uri> [label]\n       \
         probe pair-lite <addr> <host-id> <code> [label]\n       \
         probe machines\n       \
         probe <machine> [project] [--once]"
    );
    std::process::exit(2)
}

fn print(v: &impl serde::Serialize) {
    println!("{}", serde_json::to_string_pretty(v).unwrap_or_default());
}

async fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let bridge = match std::env::var_os("JG_BRIDGE_DIR") {
        Some(d) => {
            let d = std::path::PathBuf::from(d);
            Bridge::open(d.join("tunnel"), d.join("app"), NAME)?
        }
        None => Bridge::open_default(NAME)?,
    };
    let a = |i: usize| args.get(i).map(String::as_str);
    match a(0) {
        None => usage(),
        Some("pair") => {
            let (Some(t), Some(c)) = (a(1), a(2)) else { usage() };
            eprintln!("device {}: waiting for the host to approve…", bridge.device_id());
            print(&bridge.pair_ticket(t, c, NAME, a(3)).await?);
        }
        Some("pair-uri") => {
            let Some(u) = a(1) else { usage() };
            let offer = Bridge::inspect_uri(u)?;
            eprintln!("offer: {}", serde_json::to_string(&offer).unwrap_or_default());
            eprintln!("device {}: waiting for the host to approve…", bridge.device_id());
            print(&bridge.pair_uri(u, NAME, a(2)).await?);
        }
        Some("pair-lite") => {
            let (Some(addr), Some(host), Some(code)) = (a(1), a(2), a(3)) else { usage() };
            eprintln!("device {}: waiting for the host to approve…", bridge.device_id());
            print(&bridge.pair_lite(addr, host, code, NAME, a(4)).await?);
        }
        Some("machines") => print(&bridge.machines()?),
        Some(machine) => {
            let once = args.iter().any(|x| x == "--once");
            let project = args.iter().skip(1).find(|x| !x.starts_with("--")).cloned();
            watch(&bridge, machine, project, once).await?;
        }
    }
    Ok(())
}

async fn watch(bridge: &Bridge, machine: &str, project: Option<String>, once: bool) -> Result<()> {
    let conn = bridge.connection(
        machine,
        ConnectOptions {
            project,
            ..Default::default()
        },
    )?;
    let mut states = conn.watch_state();
    let mut cursor: Option<String> = None;
    let filter = EventFilter::default();

    loop {
        // Each time online: subscribe (from the last cursor), snapshot, stream.
        let remote = tokio::select! {
            r = conn.wait_online() => r?,
            _ = tokio::signal::ctrl_c() => break,
        };
        eprintln!("state: {}", serde_json::to_string(&conn.state()).unwrap_or_default());
        let mut sub = remote.subscribe(filter.clone(), cursor.clone());
        let snap = remote.snapshot().await?;
        print(&snap);
        probe_048(&remote, &snap).await;
        if once {
            break;
        }
        loop {
            tokio::select! {
                b = sub.next() => match b {
                    Some(Ok(batch)) => {
                        if batch.reset {
                            eprintln!("reset: events were missed, re-reading the snapshot");
                            print(&remote.snapshot().await?);
                        }
                        for e in &batch.events {
                            println!("{}", serde_json::to_string(e).unwrap_or_default());
                        }
                    }
                    Some(Err(e)) => { eprintln!("events: {e}"); break; }
                    None => break,
                },
                c = states.changed() => {
                    if c.is_err() { break; }
                    let s = states.borrow_and_update().clone();
                    eprintln!("state: {}", serde_json::to_string(&s).unwrap_or_default());
                    if !matches!(s, ConnState::Online { .. }) { break; }
                }
                _ = tokio::signal::ctrl_c() => { conn.stop(); return Ok(()); }
            }
        }
        cursor = sub.cursor();
        if conn.state().is_terminal() {
            // wait_online returns the terminal error on the next pass.
            continue;
        }
    }
    conn.stop();
    Ok(())
}

/// 0.48 checks: host_info, layout_get of the first tab, and the first
/// pane's live stream (snapshot plus a few output events). A 0.47 host
/// prints "unsupported" for each.
async fn probe_048(remote: &jg_bridge::Remote, snap: &jg_bridge::Snapshot) {
    let show = |what: &str, e: &jg_bridge::Error| {
        let why = if jg_bridge::is_unsupported(e) { "unsupported" } else { e.code() };
        eprintln!("{what}: {why}: {e}");
    };
    match remote.host_info().await {
        Ok(h) => eprintln!("host_info: {}", serde_json::to_string(&h).unwrap_or_default()),
        Err(e) => show("host_info", &e),
    }
    if let Some(tab) = snap.tabs.tabs.first() {
        match remote.layout_get(&tab.id).await {
            Ok(l) => eprintln!("layout_get {}: {}", tab.id, serde_json::to_string(&l).unwrap_or_default()),
            Err(e) => show("layout_get", &e),
        }
    }
    let Some(pane) = snap.panes.panes.first() else { return };
    match remote.pane_stream(&pane.id, Some(20)).await {
        Err(e) => show("pane_stream", &e),
        Ok(mut w) => {
            for _ in 0..5 {
                let next = tokio::time::timeout(std::time::Duration::from_secs(3), w.next()).await;
                match next {
                    Ok(Some(Ok(jg_bridge::PaneEvent::Snapshot(s)))) => eprintln!(
                        "pane_stream {}: snapshot {}x{} alt={} screen_lines={}",
                        pane.id, s.cols, s.rows, s.alternate_screen, s.screen.lines().count()
                    ),
                    Ok(Some(Ok(jg_bridge::PaneEvent::Data(d)))) => {
                        eprintln!("pane_stream {}: {} bytes", pane.id, d.len())
                    }
                    Ok(Some(Ok(ev))) => eprintln!("pane_stream {}: {ev:?}", pane.id),
                    Ok(Some(Err(e))) => return show("pane_stream", &e),
                    Ok(None) | Err(_) => return,
                }
            }
        }
    }
}
