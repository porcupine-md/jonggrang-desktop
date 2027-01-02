//! 0.54: the SDK's `NeedsInput` carries `pending` (API_GAPS #50 CLOSED),
//! `pane_open_shell` / `pane_split` / `tab_create` take `name` (#45, sent
//! only to a host whose `ping` / `host_info` version is >= 0.54.0),
//! `harness_status` reports `logged_in_source` (#34) and a stdio operator
//! that cannot start says why in a `{"jonggrang_error": …}` stderr line
//! (#29). Over a mock transport, and over the fake operator (`v054` /
//! `v0531` / `startup`).

use std::sync::Arc;

use jg_bridge::{names_panes, version_at_least, Error, MockTransport, Remote};
use serde_json::json;

fn remote(mock: &MockTransport) -> Remote {
    Remote::new(Arc::new(mock.clone())).with_project("/p")
}

fn ping(version: &str) -> serde_json::Value {
    json!({"server_time_ms": 1767225600000i64, "version": version})
}

fn shell() -> serde_json::Value {
    json!({"pane": "w1:p7", "qualified_id": "s/w1:p7", "session": "s", "tab": "w1:t3", "cwd": "/p", "owned": true})
}

#[test]
fn versions_from_054_name_panes() {
    for v in ["0.54.0", "v0.54.0", "0.54", "0.54.1-dev", "0.60.0", "1.0.0"] {
        assert!(names_panes(v), "{v}");
    }
    for v in ["0.53.1", "0.53.9", "0.49.0", "", "dev"] {
        assert!(!names_panes(v), "{v}");
    }
    assert!(version_at_least("0.53.1", (0, 53, 1)));
    assert!(!version_at_least("0.53.0", (0, 53, 1)));
}

#[tokio::test]
async fn a_054_host_gets_the_shell_name_a_053_host_never_does() {
    for (version, named) in [("0.54.0", true), ("0.53.1", false)] {
        let mock = MockTransport::new();
        mock.reply_json("ping", ping(version)).reply_json("pane_open_shell", shell());
        let r = remote(&mock);
        r.pane_open_shell(None, None, None, Some("shell 2")).await.unwrap();
        assert_eq!(r.pane_name_arg(Some("shell 3")).await.is_some(), named, "{version}");
        let call = &mock.calls_of("pane_open_shell")[0];
        assert_eq!(call.get("name").and_then(|v| v.as_str()), named.then_some("shell 2"), "{version}");
        // One ping per connection.
        assert_eq!(mock.calls_of("ping").len(), 1, "{version}");
    }
    // No name: no ping either (0.53 behaviour unchanged).
    let mock = MockTransport::new();
    mock.reply_json("pane_open_shell", shell());
    remote(&mock).pane_open_shell(None, None, None, None).await.unwrap();
    assert!(mock.calls_of("ping").is_empty());
    assert!(mock.calls_of("pane_open_shell")[0].get("name").is_none());
    // A blank name is not sent; a failed ping sends none (and is not remembered).
    let mock = MockTransport::new();
    mock.fail("ping", || Error::Closed("gone".into()))
        .fail("host_info", || Error::Closed("gone".into()))
        .reply_json("pane_open_shell", shell());
    let r = remote(&mock);
    assert_eq!(r.pane_name_arg(Some("  ")).await, None);
    r.pane_open_shell(None, None, None, Some("shell 1")).await.unwrap();
    assert!(mock.calls_of("pane_open_shell")[0].get("name").is_none());
}

#[tokio::test]
async fn team_status_keeps_pending_and_unknown_needs_input_fields_from_the_sdk() {
    let mock = MockTransport::new();
    mock.reply_json(
        "team_status",
        json!({"project": "/p", "tasks": [], "leases": [], "approvals": [],
               "agents": [{"id": "a1", "name": "worker-1", "state": "needs_input", "state_since": 5,
                           "needs_input": {"kind": "permission", "tool": "Bash", "pending": 2, "future": "x",
                                           "options": [{"key": "1", "label": "Yes", "hotkey": "y"}]}}]}),
    );
    let v = remote(&mock).team_status_json().await.unwrap();
    let n = &v["agents"][0]["needs_input"];
    assert_eq!(n["pending"], 2);
    assert_eq!(n["future"], "x");
    assert_eq!(n["options"][0]["hotkey"], "y");
    assert!(mock.calls_of("team_status").len() == 1);
}

#[tokio::test]
async fn harness_status_carries_logged_in_source() {
    let mock = MockTransport::new();
    mock.reply_json(
        "harness_status",
        json!({"harnesses": [
            {"harness": "claude", "installed": true, "logged_in": true, "logged_in_source": "credential_file", "how": "~/.claude/.credentials.json"},
            {"harness": "pi", "installed": true, "logged_in": "unknown"}]}),
    );
    let h = remote(&mock).harness_status().await.unwrap();
    assert_eq!(h.harnesses[0].logged_in_source.as_deref(), Some("credential_file"));
    assert_eq!(h.harnesses[1].logged_in_source, None);
    let v = serde_json::to_value(&h).unwrap();
    assert_eq!(v["harnesses"][0]["logged_in_source"], "credential_file");
}

#[test]
fn startup_reason_reads_the_jonggrang_error_line() {
    let err = "jonggrang: operator: bad mode\nhint: pass --mode control\n\
               {\"jonggrang_error\":{\"code\":\"mode\",\"message\":\"invalid mode `x`\",\"hint\":\"pass --mode control\"}}";
    let e = jg_bridge::startup_reason(err, Some(84)).unwrap();
    assert!(matches!(&e, Error::Refused(m) if m == "[startup] mode: invalid mode `x` (hint: pass --mode control)"), "{e:?}");
    assert!(jg_bridge::startup_reason("ssh: connect to host x port 22: No route to host", Some(255)).is_none());
}

#[cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]
mod stdio {
    use std::path::PathBuf;
    use std::sync::Arc;

    use jg_bridge::{Error, Remote, StdioCommand, StdioTransport, Transport, TransportKind};

    fn cmd(word: &str) -> StdioCommand {
        StdioCommand {
            program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
            args: vec![word.to_owned()],
            kind: TransportKind::Ssh,
            target: "me@box".into(),
        }
    }

    #[tokio::test]
    async fn the_shell_name_reaches_a_054_host_and_is_dropped_for_0531() {
        for (word, named) in [("v054", true), ("v0531", false)] {
            let t = Arc::new(StdioTransport::open(cmd(word), "sdk054-test").await.unwrap());
            let r = Remote::new(t.clone()).with_project("/p");
            // The 0.53.1 fake refuses an unknown `name`: this passes only if the bridge drops it.
            let sh = r.pane_open_shell(None, None, None, Some("shell 1")).await.unwrap();
            assert_eq!(sh.qualified_id.as_deref(), Some("s/w1:p7"), "{word}");
            assert_eq!(sh.name.as_deref(), named.then_some("shell 1"), "{word}");
            t.close().await;
        }
    }

    #[tokio::test]
    async fn a_startup_failure_says_why() {
        let e = match StdioTransport::open(cmd("startup"), "sdk054-test").await {
            Ok(_) => panic!("the fake should not start"),
            Err(e) => e,
        };
        match &e {
            Error::Refused(m) => {
                assert!(m.starts_with("[startup] not_running: candi is not running in session main"), "{m}");
                assert!(m.contains("(hint: start it with `jonggrang up`)"), "{m}");
            }
            other => panic!("{other:?}"),
        }
    }
}
