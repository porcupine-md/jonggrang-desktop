//! 0.53.1: operator `pane_write` passes utf8 `data` byte-exact (a lone
//! `"\r"`, space or tab is no longer refused, API_GAPS #51 CLOSED). The
//! bridge sends utf8 to a host >= 0.53.1 and keeps base64 for 0.53.0, from
//! the version `ping` (or `host_info`) reports, once per connection. Over a
//! mock transport, and over the fake operator (`v0531` / `v053`).

use std::sync::Arc;

use jg_bridge::{base64, writes_utf8_exact, Error, MockTransport, Remote, PANE_WRITE_MAX};
use serde_json::json;

fn remote(mock: &MockTransport) -> Remote {
    Remote::new(Arc::new(mock.clone())).with_project("/p")
}

fn ping(version: &str) -> serde_json::Value {
    json!({"server_time_ms": 1767225600000i64, "version": version})
}

#[test]
fn versions_from_0531_on_write_utf8() {
    for v in ["0.53.1", "v0.53.1", "0.53.2", "0.54.0", "0.54", "1.0.0", "0.53.1-dev", " 0.60.0 "] {
        assert!(writes_utf8_exact(v), "{v}");
    }
    for v in ["0.53.0", "0.53", "0.52.9", "0.49.0", "", "dev", "0.x.1"] {
        assert!(!writes_utf8_exact(v), "{v}");
    }
}

#[tokio::test]
async fn a_0531_host_gets_utf8_and_is_pinged_once() {
    let mock = MockTransport::new();
    mock.reply_json("ping", ping("0.53.1")).reply("pane_write", "(ok)");
    let r = remote(&mock);
    for ws in ["\r", " ", "\t", "  \r\n", "ls\r"] {
        r.pane_write("s/w1:p7", ws).await.unwrap();
    }
    let w = mock.calls_of("pane_write");
    assert_eq!(w[0], json!({"pane": "s/w1:p7", "data": "\r", "encoding": "utf8", "project": "/p"}));
    let sent: Vec<&str> = w.iter().map(|c| c["data"].as_str().unwrap()).collect();
    assert_eq!(sent, ["\r", " ", "\t", "  \r\n", "ls\r"]);
    assert!(w.iter().all(|c| c["encoding"] == "utf8"));
    // The version is read once per connection, and clones share it.
    r.with_project("/q").pane_write("s/w1:p7", "x").await.unwrap();
    assert_eq!(mock.calls_of("ping").len(), 1);

    // Long text: 64 KiB calls, never cut inside a character, as utf8 strings.
    let long = "é".repeat(40_000);
    r.pane_write("s/w1:p7", &long).await.unwrap();
    let parts: Vec<String> = mock.calls_of("pane_write")[6..].iter().map(|c| c["data"].as_str().unwrap().to_owned()).collect();
    let (a, b) = long.split_at(PANE_WRITE_MAX);
    assert_eq!(parts, [a, b]);

    // Raw bytes stay base64 on every host (they need not be UTF-8).
    r.pane_write_bytes("s/w1:p7", &[0xff, 0x1b]).await.unwrap();
    let last = mock.calls_of("pane_write").pop().unwrap();
    assert_eq!((last["data"].as_str(), last["encoding"].as_str()), (Some(base64(&[0xff, 0x1b]).as_str()), Some("base64")));
}

#[tokio::test]
async fn a_0530_host_keeps_base64() {
    let mock = MockTransport::new();
    mock.reply_json("ping", ping("0.53.0")).reply("pane_write", "(ok)");
    let r = remote(&mock);
    r.pane_write("w1:p7", "\r").await.unwrap();
    r.pane_write("w1:p7", "ls").await.unwrap();
    let w = mock.calls_of("pane_write");
    assert_eq!(w[0], json!({"pane": "w1:p7", "data": base64(b"\r"), "encoding": "base64", "project": "/p"}));
    assert_eq!(w[1]["data"], base64(b"ls"));
    assert_eq!(mock.calls_of("ping").len(), 1);
}

#[tokio::test]
async fn an_earlier_ping_decides_without_another_one() {
    let mock = MockTransport::new();
    mock.reply_json("ping", ping("0.53.1")).reply("pane_write", "(ok)");
    let r = remote(&mock);
    r.host_ping().await.unwrap();
    r.pane_write("w1:p7", "\r").await.unwrap();
    assert_eq!(mock.calls_of("ping").len(), 1);
    assert_eq!(mock.calls_of("pane_write")[0]["encoding"], "utf8");
    assert!(r.pane_write_utf8().await);
}

#[tokio::test]
async fn a_failed_ping_writes_base64_and_is_not_remembered() {
    let mock = MockTransport::new();
    mock.fail("ping", || Error::Closed("blip".into()))
        .reply_json("ping", ping("0.53.1"))
        .reply("pane_write", "(ok)");
    let r = remote(&mock);
    r.pane_write("w1:p7", "\r").await.unwrap();
    r.pane_write("w1:p7", "\r").await.unwrap();
    let w = mock.calls_of("pane_write");
    assert_eq!((w[0]["encoding"].as_str(), w[1]["encoding"].as_str()), (Some("base64"), Some("utf8")));
    assert_eq!(mock.calls_of("ping").len(), 2);
}

#[tokio::test]
async fn a_host_without_ping_is_read_from_host_info() {
    let mock = MockTransport::new();
    mock.fail("ping", || Error::Tool {
        tool: "ping".into(),
        message: "unknown tool: ping".into(),
        code: Some("not_found".into()),
        detail: Some("unknown_tool".into()),
    })
    .reply_json("host_info", json!({"host": "box", "version": "0.52.0", "os": "linux", "arch": "x86_64"}))
    .reply("pane_write", "(ok)");
    let r = remote(&mock);
    assert!(!r.pane_write_utf8().await);
    r.pane_write("w1:p7", " ").await.unwrap();
    assert_eq!(mock.calls_of("pane_write")[0]["encoding"], "base64");
    assert_eq!(mock.calls_of("host_info").len(), 1);
}

#[cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]
mod stdio {
    use std::path::PathBuf;
    use std::sync::Arc;

    use jg_bridge::{Remote, StdioCommand, StdioTransport, Transport, TransportKind};
    use serde_json::{json, Value};

    async fn open(word: &str) -> Arc<StdioTransport> {
        let cmd = StdioCommand {
            program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
            args: vec![word.to_owned()],
            kind: TransportKind::Local,
            target: String::new(),
        };
        Arc::new(StdioTransport::open(cmd, "sdk0531-test").await.unwrap())
    }

    async fn writes(t: &StdioTransport) -> Value {
        serde_json::from_str(&t.call_text("writes", json!({})).await.unwrap()).unwrap()
    }

    #[tokio::test]
    async fn whitespace_reaches_both_hosts_utf8_on_0531_base64_on_0530() {
        for (word, enc) in [("v0531", "utf8"), ("v053", "base64")] {
            let t = open(word).await;
            let r = Remote::new(t.clone()).with_project("/p");
            for d in ["echo hi", "\r", " \t "] {
                r.pane_write("s/w1:p7", d).await.unwrap();
            }
            let w = writes(&t).await;
            let got: Vec<(&str, &str)> = w
                .as_array()
                .unwrap()
                .iter()
                .map(|x| (x["text"].as_str().unwrap(), x["encoding"].as_str().unwrap()))
                .collect();
            assert_eq!(got, [("echo hi", enc), ("\r", enc), (" \t ", enc)], "{word}");
            t.close().await;
        }
        // The 0.53.1 fake takes a lone Enter in utf8; the 0.53.0 one mirrors the bug.
        let t = open("v0531").await;
        t.call_text("pane_write", json!({"pane": "s/w1:p7", "data": "\r", "encoding": "utf8"})).await.unwrap();
        t.close().await;
        let t = open("v053").await;
        assert!(t.call_text("pane_write", json!({"pane": "s/w1:p7", "data": "\r", "encoding": "utf8"})).await.is_err());
        t.close().await;
    }
}
