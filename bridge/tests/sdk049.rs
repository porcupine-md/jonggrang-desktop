//! 0.49 additions over a mock transport.

use std::sync::Arc;

use jg_bridge::{Error, MockTransport, Remote};
use serde_json::json;

#[tokio::test]
async fn gate_log_typed() {
    let t = MockTransport::new();
    t.reply_json(
        "gate_log",
        json!({"task": "t3", "path": "/p/.jonggrang/gates/t3.log", "bytes": 90000,
               "truncated": true, "text": "test foo ... FAILED\n"}),
    );
    let r = Remote::new(Arc::new(t.clone())).with_project("app");
    let log = r.gate_log("t3", Some(4096)).await.unwrap();
    assert_eq!(log.task, "t3");
    assert!(log.truncated);
    assert_eq!(log.bytes, 90000);
    assert!(log.text.contains("FAILED"));
    let call = &t.calls_of("gate_log")[0];
    assert_eq!(call["task"], "t3");
    assert_eq!(call["max_bytes"], 4096);
    assert_eq!(call["project"], "app");
}

#[tokio::test]
async fn gate_log_missing_is_an_error() {
    let t = MockTransport::new();
    t.fail("gate_log", || Error::Invalid("no gate log for task t9".into()));
    let r = Remote::new(Arc::new(t));
    let e = r.gate_log("t9", None).await.unwrap_err();
    assert!(e.to_string().contains("no gate log"));
}
