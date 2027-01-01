//! `pane_send` always names `enter`: the host presses Enter when it is missing
//! ("Enter unless `enter: false`"), so typed text in focus mode was submitted.

use std::sync::Arc;

use jg_bridge::{MockTransport, Remote};

#[tokio::test]
async fn pane_send_sends_enter_false_explicitly() {
    let mock = MockTransport::new();
    let r = Remote::new(Arc::new(mock.clone()));
    let _ = r.pane_send("w1:p1", "ls", false).await;
    let _ = r.pane_send("w1:p1", "ls", true).await;
    let calls = mock.calls_of("pane_send");
    assert_eq!(calls[0]["enter"], false, "{}", calls[0]);
    assert_eq!(calls[1]["enter"], true, "{}", calls[1]);
}
