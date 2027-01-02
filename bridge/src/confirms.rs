//! Host confirms that are pending now, including those that started before
//! this client connected (API_GAPS #19).
//!
//! `events_wait` starts at "now", so a `host.confirm_pending` sent before the
//! first poll never reaches the client. The SDK's `Operator::confirms` does
//! not help here: it is a live broadcast of confirms for this connection's
//! own calls, not a list. The host does offer `events_history` (0.48), which
//! returns the recent `host.confirm_pending` / `host.confirm_resolved`
//! events (asked for by exact kind, see [`CONFIRM_KINDS`]); [`pending_confirms`] reduces
//! them to the confirms still waiting.

use std::time::{SystemTime, UNIX_EPOCH};

use jonggrang_sdk::api::EventsHistoryArgs;
use jonggrang_sdk::{Result, Value};
use serde::{Deserialize, Serialize};

use crate::remote::Remote;

/// The event kinds [`Remote::pending_confirms`] asks `events_history` for.
/// Exact kinds: the host's kinds filter matches whole dot segments
/// (`kind == k || kind.starts_with(k + ".")`), so `host.confirm` would match
/// neither, and `host` would let other host events eat into the 500 cap.
pub const CONFIRM_KINDS: [&str; 2] = ["host.confirm_pending", "host.confirm_resolved"];

/// How many recent `host.confirm_*` events [`Remote::pending_confirms`] reads
/// (the host's maximum).
pub const CONFIRM_HISTORY: u64 = 500;

/// A control-mode action waiting for the host user's confirm: the data of
/// its `host.confirm_pending` event.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PendingConfirm {
    /// The confirm id (also in `host.confirm_resolved`).
    pub id: String,
    #[serde(default)]
    pub tool: String,
    #[serde(default)]
    pub why: Option<String>,
    /// The target pane, when the tool has one.
    #[serde(default)]
    pub pane: Option<String>,
    /// The asking operator client's name.
    #[serde(default)]
    pub client: Option<String>,
    /// The host's timeout for the answer, in seconds.
    #[serde(default)]
    pub secs: Option<u64>,
    /// When it started (epoch ms).
    #[serde(default)]
    pub at_ms: Option<u64>,
}

impl PendingConfirm {
    /// Epoch ms it times out, when the event said.
    pub fn until_ms(&self) -> Option<u64> {
        Some(self.at_ms? + self.secs? * 1000)
    }
}

fn str_of(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned)
}

/// The confirms still pending after `events` (oldest first; `events_history`
/// order): each `host.confirm_pending` not followed by a
/// `host.confirm_resolved` with its id, and not timed out at `now_ms`. Other
/// kinds are ignored. Accepts the `{events: [...]}` object or a bare array.
pub fn pending_confirms(events: &Value, now_ms: u64) -> Vec<PendingConfirm> {
    let list = events
        .get("events")
        .and_then(Value::as_array)
        .or_else(|| events.as_array());
    let mut out: Vec<PendingConfirm> = vec![];
    for e in list.into_iter().flatten() {
        let Some(id) = str_of(e, "id") else { continue };
        match e.get("kind").and_then(Value::as_str) {
            Some("host.confirm_pending") => {
                if out.iter().any(|c| c.id == id) {
                    continue;
                }
                out.push(PendingConfirm {
                    id,
                    tool: str_of(e, "tool").unwrap_or_default(),
                    why: str_of(e, "why"),
                    pane: str_of(e, "pane"),
                    client: str_of(e, "client"),
                    secs: e.get("secs").and_then(Value::as_u64),
                    at_ms: e.get("at_ms").and_then(Value::as_u64),
                });
            }
            Some("host.confirm_resolved") => out.retain(|c| c.id != id),
            _ => {}
        }
    }
    out.retain(|c| c.until_ms().is_none_or(|u| u > now_ms));
    out
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl Remote {
    /// The host confirms pending now (control-mode actions waiting for the
    /// host user), from `events_history`. Unscoped, like the event loop: the
    /// host already limits host events to this device's scope. A host before
    /// 0.48 refuses it ([`crate::is_unsupported`]): show none then.
    pub async fn pending_confirms(&self) -> Result<Vec<PendingConfirm>> {
        let args = EventsHistoryArgs::new()
            .kinds(CONFIRM_KINDS)
            .n(CONFIRM_HISTORY);
        let v = self.unscoped().run(args).await?;
        Ok(pending_confirms(&v, now_ms()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_unresolved_unexpired_confirms_once() {
        let evs = json!({"events": [
            {"kind": "host.confirm_pending", "id": "a", "tool": "pane_send", "why": "shell", "pane": "w1:p3", "client": "phone", "secs": 60, "at_ms": 1_000},
            {"kind": "host.confirm_pending", "id": "b", "tool": "git_commit", "secs": 60, "at_ms": 2_000},
            {"kind": "host.notify", "title": "x", "at_ms": 2_500},
            {"kind": "host.confirm_resolved", "id": "b", "outcome": "denied", "at_ms": 3_000},
            {"kind": "host.confirm_pending", "id": "a", "tool": "pane_send", "secs": 60, "at_ms": 1_000},
            {"kind": "host.confirm_pending", "id": "old", "tool": "tab_close", "secs": 1, "at_ms": 1_000},
            {"kind": "host.confirm_pending", "tool": "no id"}
        ]});
        let p = pending_confirms(&evs, 10_000);
        assert_eq!(p.len(), 1, "{p:?}");
        assert_eq!(p[0].id, "a");
        assert_eq!(p[0].pane.as_deref(), Some("w1:p3"));
        assert_eq!(p[0].until_ms(), Some(61_000));
        // Past its timeout it is gone even without a resolved event.
        assert!(pending_confirms(&evs, 61_000).is_empty());
        // A bare array works too; no secs means it never times out here.
        let bare = json!([{"kind": "host.confirm_pending", "id": "z", "tool": "t"}]);
        assert_eq!(pending_confirms(&bare, u64::MAX).len(), 1);
    }
}
