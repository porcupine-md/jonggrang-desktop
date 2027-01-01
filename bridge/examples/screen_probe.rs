//! Runs the screen parsers over text files: `cargo run --example screen_probe -- <harness> <file>...`.
fn main() {
    let mut args = std::env::args().skip(1);
    let harness = args.next().expect("harness");
    for f in args {
        let text = std::fs::read_to_string(&f).expect("read");
        let n = jg_bridge::detect_needs_input(&text, &harness);
        let items = jg_bridge::parse_transcript(&text, &harness);
        let raw = items.iter().filter(|i| matches!(i, jg_bridge::Item::Raw { .. })).count();
        if std::env::var_os("RAW").is_some() {
            for i in &items {
                if let jg_bridge::Item::Raw { text } = i {
                    println!("  RAW: {}", text.lines().next().unwrap_or(""));
                }
            }
        }
        println!("{f}: needs_input={:?} items={} raw={raw}", n.map(|n| n.question), items.len());
    }
}
