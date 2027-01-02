//! 0.53 additions, against a 0.53 and a 0.52 host: typed files/git/host/
//! session results, structured error codes, `ping`, `project.opened` /
//! `project.closed`, the `pane.process` shape without `exit_code`, and the
//! interactive terminal (`pane_open_shell`, `pane_write`, `pane_resize`,
//! `pane_close`). Over a mock transport, and over the fake operator
//! (`tests/fixtures/fake_operator.py`, `v053` = a 0.53 host, `v052` = 0.52).

use std::sync::Arc;

use jg_bridge::{base64, is_unsupported, Error, Event, Features, MockTransport, Remote};
use serde_json::{json, Value};

fn remote(mock: &MockTransport) -> Remote {
    Remote::new(Arc::new(mock.clone())).with_project("/p")
}

fn unknown_tool(tool: &'static str) -> impl Fn() -> Error + Send + Sync + 'static {
    // What the 0.53 SDK makes of a 0.52 host's `unknown tool` refusal.
    move || Error::Tool {
        tool: tool.into(),
        message: format!("unknown tool: {tool}"),
        code: Some("not_found".into()),
        detail: Some("unknown_tool".into()),
    }
}

#[tokio::test]
async fn typed_results_decode_the_host_json() {
    let mock = MockTransport::new();
    mock.reply_json(
        "files_list",
        json!({"path": "", "depth": 1, "total": 2, "offset": 0, "capped": false,
               "entries": [{"path": "src", "name": "src", "type": "dir", "git_changed": true},
                           {"path": "a.rs", "name": "a.rs", "type": "file", "size": 12, "git": " M"}]}),
    )
    .reply_json("grep", json!({"pattern": "fn", "path": "", "matches": [{"path": "a.rs", "line": 3, "text": "fn x"}], "truncated": false}))
    .reply_json("git_status", json!({"branch": "main", "ahead": 1, "staged": [{"path": "a.rs", "status": "modified"}], "untracked": ["n.txt"]}))
    .reply_json("git_branches", json!({"current": "main", "branches": [{"name": "main", "current": true, "commit": "abc1234"}]}))
    .reply_json("host_info", json!({"host": "box", "version": "0.53.0", "os": "macos", "arch": "aarch64", "uptime_secs": 99, "mode": "control", "new_field": 1}))
    .reply_json("session_create", json!({"created": true, "session": {"name": "work"}}));
    let r = remote(&mock);
    let f = r.files_list(None, Some(1), None, None, false).await.unwrap();
    assert_eq!((f.entries[0].r#type.as_str(), f.entries[1].size), ("dir", Some(12)));
    assert_eq!(f.entries[0].git_changed, Some(true));
    let g = r.grep("fn", None, false, false, None).await.unwrap();
    assert_eq!(g.matches[0].line, 3);
    let s = r.git_status().await.unwrap();
    assert_eq!((s.branch.as_deref(), s.ahead, s.staged[0].status.as_str()), (Some("main"), 1, "modified"));
    let b = r.git_branches(false).await.unwrap();
    assert_eq!(b.branches[0].commit, "abc1234");
    let h = r.host_info().await.unwrap();
    // macOS uptime (0.53); unknown fields are kept.
    assert_eq!((h.uptime_secs, h.mode.as_str()), (Some(99), "control"));
    assert_eq!(h.extra.get("new_field"), Some(&json!(1)));
    let c = r.session_create("work").await.unwrap();
    assert!(c.created);
    assert_eq!(c.session.name, "work");
    // The JSON the app gets keeps the wire names (`type`, not `r#type`).
    let v = serde_json::to_value(&f).unwrap();
    assert_eq!(v["entries"][0]["type"], "dir");
}

#[tokio::test]
async fn a_052_host_json_decodes_the_same() {
    // 0.52 hosts sent host_info without uptime on macOS and no harnesses.
    let mock = MockTransport::new();
    mock.reply_json("host_info", json!({"host": "box", "version": "0.52.0", "os": "macos", "arch": "aarch64", "uptime_secs": null}));
    let h = remote(&mock).host_info().await.unwrap();
    assert_eq!((h.version.as_str(), h.uptime_secs, h.harnesses.len()), ("0.52.0", None, 0));
}

#[tokio::test]
async fn error_codes_are_structured() {
    let mock = MockTransport::new();
    mock.fail("team_status", || Error::Tool {
        tool: "team_status".into(),
        message: "pass project: a or b".into(),
        code: Some("invalid_args".into()),
        detail: Some("project_ambiguous".into()),
    })
    .fail("grep", unknown_tool("grep"))
    .fail("pane_write", || Error::Tool {
        tool: "pane_write".into(),
        message: "unsupported: candi is too old for pane_write".into(),
        code: Some("unsupported".into()),
        detail: Some("unsupported".into()),
    });
    let r = remote(&mock);
    let e = r.team_status().await.unwrap_err();
    assert_eq!(e.code(), "invalid_args");
    assert!(matches!(&e, Error::Tool { detail: Some(d), .. } if d == "project_ambiguous"));
    assert!(!is_unsupported(&e));
    // unknown_tool (now the detail under not_found) and unsupported hide the feature.
    assert!(is_unsupported(&r.grep("x", None, false, false, None).await.unwrap_err()));
    assert!(is_unsupported(&r.pane_write("w1:p1", "ls\r").await.unwrap_err()));
    // A 0.52 host's old-style code is still recognised.
    let old = Error::Tool { tool: "x".into(), message: "nope".into(), code: Some("unknown_tool".into()), detail: None };
    assert!(is_unsupported(&old));
    // A JSON-RPC error: unknown method, or a capability not negotiated.
    let rpc = |code, host: Option<&str>| Error::Rpc { code, message: "m".into(), host_code: host.map(Into::into) };
    assert!(is_unsupported(&rpc(-32601, Some("not_found"))));
    assert!(is_unsupported(&rpc(-32601, Some("unsupported"))));
    assert!(!is_unsupported(&rpc(-32602, Some("invalid_args"))));
}

#[tokio::test]
async fn ping_on_a_053_host_and_host_info_on_a_052_host() {
    let mock = MockTransport::new();
    mock.reply_json("ping", json!({"server_time_ms": 1767225600000i64, "version": "0.53.0"}));
    let p = remote(&mock).host_ping().await.unwrap();
    assert_eq!((p.server_time_ms, p.version.as_str(), p.via.as_str()), (Some(1767225600000), "0.53.0", "ping"));
    assert!(mock.calls_of("host_info").is_empty());

    let old = MockTransport::new();
    old.fail("ping", unknown_tool("ping"))
        .reply_json("host_info", json!({"host": "box", "version": "0.52.0", "os": "linux", "arch": "x86_64"}));
    let p = remote(&old).host_ping().await.unwrap();
    assert_eq!((p.server_time_ms, p.version.as_str(), p.via.as_str()), (None, "0.52.0", "host_info"));

    // Another failure is not hidden behind the fallback.
    let down = MockTransport::new();
    down.fail("ping", || Error::Closed("gone".into()));
    assert!(matches!(remote(&down).host_ping().await, Err(Error::Closed(_))));
}

#[test]
fn features_mark_the_053_tools() {
    let f = Features::from_tools(&["ping", "pane_open_shell", "pane_write", "pane_resize", "agent_transcript"]);
    assert!(f.shell && f.ping && f.v053 && f.transcript);
    let f = Features::from_tools(&["agent_transcript", "lease_requests"]);
    assert!(!f.shell && !f.ping && !f.v053);
}

#[test]
fn project_events_and_the_053_pane_process_shape() {
    let e = Event::decode(json!({"kind": "project.opened", "project": "/p", "session": "jg-p", "workspace": "w2"}));
    let Event::Project { opened, ref project, ref session, ref workspace, .. } = e else { panic!("{e:?}") };
    assert!(opened);
    assert_eq!((project.as_deref(), session.as_deref(), workspace.as_deref()), (Some("/p"), Some("jg-p"), Some("w2")));
    assert_eq!(e.project(), Some("/p"));
    assert!(!e.touches_board() && !e.touches_layout());
    let e = Event::decode(json!({"kind": "project.closed", "project": "/p", "session": "jg-p", "workspace": "w2"}));
    assert!(matches!(e, Event::Project { opened: false, .. }));
    // The app sees it tagged `project`.
    assert_eq!(serde_json::to_value(&e).unwrap()["type"], "project");

    // 0.53 pane.process exited: no exit_code; 0.52 sent it as null.
    for raw in [
        json!({"kind": "pane.process", "pane": "w1:p1", "state": "exited", "program": "cargo"}),
        json!({"kind": "pane.process", "pane": "w1:p1", "state": "exited", "program": "cargo", "exit_code": null}),
    ] {
        let e = Event::decode(raw);
        let Event::PaneChange { ref what, ref raw, .. } = e else { panic!("{e:?}") };
        assert_eq!(what, "process");
        assert_eq!(raw["state"], "exited");
        assert!(raw.get("exit_code").map_or(true, Value::is_null));
    }
}

#[tokio::test]
async fn interactive_terminal_calls() {
    let mock = MockTransport::new();
    mock.reply_json(
        "pane_open_shell",
        json!({"pane": "w1:p7", "qualified_id": "s/w1:p7", "session": "s", "tab": "w1:t3", "cwd": "/p/src", "owned": true}),
    )
    .reply_json("ping", json!({"server_time_ms": 1767225600000i64, "version": "0.53.0"}))
    .reply("pane_write", "written")
    .reply_json("pane_resize", json!({"pane": "s/w1:p7", "cols": 120, "rows": 40}))
    .reply("pane_close", "closed s/w1:p7");
    let r = remote(&mock);
    let sh = r.pane_open_shell(Some("src"), Some("cargo test"), None).await.unwrap();
    assert_eq!((sh.id(), sh.owned), ("s/w1:p7", true));
    assert_eq!(mock.calls_of("pane_open_shell")[0], json!({"cwd": "src", "command": "cargo test", "project": "/p"}));

    // Base64 even for text on 0.53.0: it trims utf8 data, refusing a lone "\r"
    // (API_GAPS #51). 0.53.1 gets utf8: tests/sdk0531.rs.
    r.pane_write(sh.id(), "ls\r").await.unwrap();
    assert_eq!(mock.calls_of("pane_write")[0], json!({"pane": "s/w1:p7", "data": base64(b"ls\r"), "encoding": "base64", "project": "/p"}));
    r.pane_write_bytes(sh.id(), &[0x1b, b'[', b'A']).await.unwrap();
    assert_eq!(mock.calls_of("pane_write")[1]["data"], base64(b"\x1b[A"));
    assert_eq!(mock.calls_of("pane_write")[1]["encoding"], "base64");
    // Long text goes in 64 KiB calls, never cut inside a character.
    let long = "é".repeat(40_000);
    r.pane_write(sh.id(), &long).await.unwrap();
    let parts: Vec<String> = mock.calls_of("pane_write")[2..].iter().map(|c| c["data"].as_str().unwrap().to_owned()).collect();
    let (a, b) = long.split_at(jg_bridge::PANE_WRITE_MAX);
    assert_eq!(parts, [base64(a.as_bytes()), base64(b.as_bytes())]);
    // Whitespace-only writes go out whole.
    for (i, ws) in ["\r", " ", "\t", "  \r\n"].into_iter().enumerate() {
        r.pane_write(sh.id(), ws).await.unwrap();
        assert_eq!(mock.calls_of("pane_write")[4 + i]["data"], base64(ws.as_bytes()), "{ws:?}");
    }

    r.pane_resize(sh.id(), 120, 40).await.unwrap();
    assert_eq!(mock.calls_of("pane_resize")[0], json!({"pane": "s/w1:p7", "cols": 120, "rows": 40, "project": "/p"}));
    r.pane_close(sh.id()).await.unwrap();
    assert_eq!(mock.calls_of("pane_close")[0], json!({"pane": "s/w1:p7", "project": "/p"}));
}

#[tokio::test]
async fn a_052_host_has_no_terminal_tools() {
    let mock = MockTransport::new();
    mock.fail("pane_open_shell", unknown_tool("pane_open_shell"));
    let e = remote(&mock).pane_open_shell(None, None, None).await.unwrap_err();
    assert!(is_unsupported(&e));
}

#[test]
fn base64_matches_the_rfc_vectors() {
    for (i, o) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foob", "Zm9vYg=="), ("fooba", "Zm9vYmE="), ("foobar", "Zm9vYmFy")] {
        assert_eq!(base64(i.as_bytes()), o);
    }
}

#[cfg(all(unix, not(any(target_os = "ios", target_os = "android"))))]
mod stdio {
    use std::path::PathBuf;
    use std::sync::Arc;
    use std::time::Duration;

    use jg_bridge::{is_unsupported, Error, Event, EventFilter, Remote, StdioCommand, StdioTransport, Transport, TransportKind};
    use serde_json::{json, Value};

    fn fake(words: &[&str]) -> StdioCommand {
        StdioCommand {
            program: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/fake_operator.py"),
            args: words.iter().map(|s| s.to_string()).collect(),
            kind: TransportKind::Local,
            target: String::new(),
        }
    }

    async fn open(words: &[&str]) -> Arc<StdioTransport> {
        Arc::new(StdioTransport::open(fake(words), "sdk053-test").await.unwrap())
    }

    #[tokio::test]
    async fn a_053_host_sends_data_code_and_the_052_host_only_the_finer_one() {
        for (words, detail) in [(&["v053"][..], "project_not_found"), (&["v052"][..], "project_not_found")] {
            let t = open(words).await;
            match t.call_text("fail", json!({})).await {
                Err(Error::Tool { code, detail: d, .. }) => {
                    assert_eq!(code.as_deref(), Some("not_found"), "{words:?}");
                    assert_eq!(d.as_deref(), Some(detail));
                }
                other => panic!("{other:?}"),
            }
            assert!(is_unsupported(&t.call_text("nope", json!({})).await.unwrap_err()));
        }
    }

    #[tokio::test]
    async fn terminal_ping_and_events_over_a_053_host() {
        let t = open(&["v053"]).await;
        let r = Remote::new(t.clone()).with_project("/p");
        let f = r.features().await.unwrap();
        assert!(f.shell && f.ping && f.v053);
        let p = r.host_ping().await.unwrap();
        assert_eq!((p.via.as_str(), p.version.as_str()), ("ping", "0.53.0"));

        let sh = r.pane_open_shell(Some("src"), None, None).await.unwrap();
        assert_eq!((sh.id(), sh.cwd.as_deref()), ("s/w1:p7", Some("src")));
        r.pane_write(sh.id(), "ls").await.unwrap();
        r.pane_write_bytes(sh.id(), b"\x03").await.unwrap();
        // A lone Enter and whitespace-only text reach the host intact (the
        // fake refuses them in utf8, like jg-mcp 0.53: API_GAPS #51).
        r.pane_write(sh.id(), "\r").await.unwrap();
        r.pane_write(sh.id(), " \t ").await.unwrap();
        let w: Value = serde_json::from_str(&t.call_text("writes", json!({})).await.unwrap()).unwrap();
        assert_eq!(w[0], json!({"pane": "s/w1:p7", "data": "bHM=", "encoding": "base64", "text": "ls"}));
        assert_eq!(w[1], json!({"pane": "s/w1:p7", "data": "Aw==", "encoding": "base64", "text": "\u{3}"}));
        assert_eq!((w[2]["text"].as_str(), w[3]["text"].as_str()), (Some("\r"), Some(" \t ")));
        let e = t.call_text("pane_write", json!({"pane": "s/w1:p7", "data": "\r", "encoding": "utf8"})).await.unwrap_err();
        assert!(e.to_string().contains("missing required argument"), "the fake mirrors the 0.53 bug: {e}");
        r.pane_resize(sh.id(), 100, 30).await.unwrap();
        let e = r.pane_resize("w1:p1", 100, 30).await.unwrap_err();
        assert_eq!(e.code(), "refused");

        // Pushed events: task.done, then project.opened and pane.process without exit_code.
        let mut sub = r.subscribe(EventFilter::default(), None);
        let mut got = Vec::new();
        while got.len() < 3 {
            let b = tokio::time::timeout(Duration::from_secs(5), sub.next()).await.unwrap().unwrap().unwrap();
            got.extend(b.events);
        }
        assert!(matches!(&got[1], Event::Project { opened: true, session: Some(s), .. } if s == "jg-p"));
        assert!(matches!(&got[2], Event::PaneChange { what, raw, .. } if what == "process" && raw.get("exit_code").is_none()));
    }

    /// The scroll jump (jonggrang2 operator-no-geometry-claim-3): on a host
    /// before 0.54 every plain-text `pane_read` of scrollback makes candi
    /// wheel-scroll an idle full-screen agent (pi) up and back down. No
    /// read the app makes may be one: scrollback reads go out as ANSI and
    /// come back plain, screen reads stay plain.
    #[tokio::test]
    async fn pane_reads_never_scroll_an_agent_on_a_053_host() {
        let t = open(&["v053"]).await;
        let r = Remote::new(t.clone()).with_project("/p");
        let scroll: Value = serde_json::from_str(&r.pane_read("w1:p1", Some(40), false).await.unwrap()).unwrap();
        assert_eq!(scroll, json!({"pane": "w1:p1", "lines": 40, "ansi": true, "project": "/p"}));
        let all: Value = serde_json::from_str(&r.pane_read("w1:p1", None, false).await.unwrap()).unwrap();
        assert_eq!(all["ansi"], json!(true));
        let screen: Value = serde_json::from_str(&r.pane_read("w1:p1", None, true).await.unwrap()).unwrap();
        assert_eq!((screen["screen"].as_bool(), screen.get("ansi")), (Some(true), None));
        let page = jg_bridge::PaneRead { lines: Some(200), offset: Some(400), ..Default::default() };
        let paged: Value = serde_json::from_str(&r.pane_read_with("w1:p1", &page).await.unwrap()).unwrap();
        assert_eq!((paged["ansi"].as_bool(), paged["offset"].as_u64()), (Some(true), Some(400)));
        // An ANSI read asked for as such keeps its escapes.
        let ansi = jg_bridge::PaneRead { lines: Some(10), ansi: true, ..Default::default() };
        assert!(r.pane_read_with("w1:p1", &ansi).await.unwrap().starts_with("\u{1b}[1;32m{"));
        let scrolls = t.call_text("scrolls", json!({})).await.unwrap();
        assert_eq!(scrolls, "[]", "a plain-text scrollback read reached the host");
        t.close().await;
    }

    #[tokio::test]
    async fn a_052_host_falls_back() {
        let t = open(&["v052"]).await;
        let r = Remote::new(t.clone()).with_project("/p");
        let f = r.features().await.unwrap();
        assert!(!f.shell && !f.ping && !f.v053);
        let p = r.host_ping().await.unwrap();
        assert_eq!((p.via.as_str(), p.server_time_ms), ("host_info", None));
        assert!(is_unsupported(&r.pane_open_shell(None, None, None).await.unwrap_err()));
        t.close().await;
    }
}

#[tokio::test]
async fn gate_log_from_the_ledger_has_no_path() {
    // 0.53: no log file (a gate run in another checkout) -> the ledger's copy, path null.
    let mock = MockTransport::new();
    mock.reply_json(
        "gate_log",
        json!({"task": "t7", "source": "ledger", "path": null, "bytes": 90000, "truncated": true,
               "passed": false, "run": "isolated", "exit": "exit code 101", "at": 1798786100,
               "text": "test b ... FAILED\n"}),
    )
    .reply_json(
        "gate_log",
        json!({"task": "t7", "source": "log", "path": ".jonggrang/gates/t7.log", "bytes": 10, "truncated": false, "text": "ok\n"}),
    );
    let r = remote(&mock);
    let log = r.gate_log("t7", None).await.unwrap();
    assert!(log.from_ledger());
    assert_eq!(log.path, None);
    assert_eq!((log.run.as_deref(), log.exit.as_deref(), log.passed), (Some("isolated"), Some("exit code 101"), Some(false)));
    assert!(log.text.ends_with("FAILED\n"));
    let v = serde_json::to_value(&log).unwrap();
    assert_eq!(v["path"], Value::Null);
    assert_eq!(v["source"], "ledger");
    let file = r.gate_log("t7", None).await.unwrap();
    assert!(!file.from_ledger());
    assert_eq!(file.path.as_deref(), Some(".jonggrang/gates/t7.log"));
}

#[tokio::test]
async fn a_052_gate_log_decodes_without_source() {
    let mock = MockTransport::new();
    mock.reply_json("gate_log", json!({"task": "t3", "path": "/p/g.log", "bytes": 3, "truncated": false, "text": "x\n"}));
    let log = remote(&mock).gate_log("t3", None).await.unwrap();
    assert_eq!((log.source.as_deref(), log.path.as_deref()), (None, Some("/p/g.log")));
    assert!(serde_json::to_value(&log).unwrap().get("source").is_none());
}

#[tokio::test]
async fn team_status_json_keeps_needs_input_pending() {
    let mock = MockTransport::new();
    mock.reply_json(
        "team_status",
        json!({"project": "/p", "tasks": [], "leases": [], "approvals": [],
               "agents": [
                 {"id": "a1", "name": "worker-1", "state": "needs_input", "state_since": 5,
                  "needs_input": {"kind": "permission", "tool": "Bash", "pending": 3, "options": [{"key": "1", "label": "Yes"}]}},
                 {"id": "a2", "name": "worker-2", "state": "needs_input", "needs_input": {"kind": "question"}},
                 {"id": "a3", "name": "worker-3", "state": "working"}]}),
    );
    let v = remote(&mock).team_status_json().await.unwrap();
    let agents = v["agents"].as_array().unwrap();
    assert_eq!(agents[0]["needs_input"]["pending"], 3);
    assert_eq!(agents[0]["needs_input"]["tool"], "Bash");
    assert!(agents[1]["needs_input"].get("pending").is_none());
    assert!(agents[2]["needs_input"].is_null());
}

#[test]
fn restore_pending_ignores_text_that_is_not_json() {
    let mut v = json!({"agents": [{"id": "a1", "needs_input": {}}]});
    jg_bridge::restore_needs_input_pending(&mut v, "no tasks");
    assert_eq!(v, json!({"agents": [{"id": "a1", "needs_input": {}}]}));
}
