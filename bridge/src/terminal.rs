//! The 0.53 operator additions: the interactive terminal
//! (`pane_open_shell`, `pane_write`, `pane_resize`, `pane_close`) and the
//! `ping` tool for the connection's latency.
//!
//! Panes a connection opened itself with `pane_open_shell` take
//! `pane_write` / `pane_send` / `pane_keys` / `pane_close` with no host
//! confirm, and only they can be resized. A 0.52 host has none of these
//! tools ([`crate::is_unsupported`]); check [`Remote::features`]
//! (`shell`, `ping`) once per connection.

use std::time::Instant;

use jonggrang_sdk::api::{
    PaneCloseArgs, PaneOpenShellArgs, PaneResizeArgs, PaneWriteArgs, PingArgs, WriteEncoding,
};
use jonggrang_sdk::{Result, Value};
use serde::{Deserialize, Serialize};

use crate::remote::Remote;
use crate::tools::is_unsupported;

/// The most `pane_write` takes per call (decoded bytes).
pub const PANE_WRITE_MAX: usize = 64 * 1024;

/// `pane_open_shell`'s result: the new shell pane, owned by this connection.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ShellPane {
    /// The pane id in its session (`w1:p4`).
    #[serde(default)]
    pub pane: String,
    /// `<session>/<pane>`: what the other pane tools take.
    #[serde(default)]
    pub qualified_id: Option<String>,
    #[serde(default)]
    pub session: Option<String>,
    #[serde(default)]
    pub tab: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    /// Always true: this connection owns it.
    #[serde(default)]
    pub owned: bool,
    /// Fields this bridge does not know yet.
    #[serde(flatten)]
    pub extra: serde_json::Map<String, Value>,
}

impl ShellPane {
    /// The id to pass to the other pane tools: qualified when the host gave one.
    pub fn id(&self) -> &str {
        self.qualified_id.as_deref().filter(|q| !q.is_empty()).unwrap_or(&self.pane)
    }
}

/// [`Remote::host_ping`]: the round trip and what the host said.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct HostPing {
    /// The call's round trip, in milliseconds.
    pub rtt_ms: u64,
    /// The host's clock when it answered (Unix ms); `None` from a host
    /// before 0.53 (timed with `host_info` instead).
    pub server_time_ms: Option<i64>,
    /// The host's jonggrang version.
    pub version: String,
    /// `ping` (0.53) or `host_info` (older hosts).
    pub via: String,
}

/// Standard base64 (with padding) of `bytes`, for `pane_write`.
pub fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                out.push(A[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

impl Remote {
    /// `ping` (0.53): the host's clock and version, timed. Cheaper than
    /// `host_info`, which older hosts (no `ping` tool) are timed with.
    pub async fn host_ping(&self) -> Result<HostPing> {
        let t = Instant::now();
        match self.run(PingArgs::new()).await {
            Ok(p) => Ok(HostPing {
                rtt_ms: t.elapsed().as_millis() as u64,
                server_time_ms: Some(p.server_time_ms),
                version: p.version,
                via: "ping".into(),
            }),
            Err(e) if is_unsupported(&e) => {
                let t = Instant::now();
                let h = self.host_info().await?;
                Ok(HostPing {
                    rtt_ms: t.elapsed().as_millis() as u64,
                    server_time_ms: None,
                    version: h.version,
                    via: "host_info".into(),
                })
            }
            Err(e) => Err(e),
        }
    }

    /// `pane_open_shell` (0.53, control): a shell pane in the project's
    /// workspace (a new `shell` tab, or a split of `tab`), in `cwd`
    /// (default: the project root), with `command` typed into it. This
    /// connection owns it: writes, resizes and close need no confirm.
    pub async fn pane_open_shell(
        &self,
        cwd: Option<&str>,
        command: Option<&str>,
        tab: Option<&str>,
    ) -> Result<ShellPane> {
        let mut a = PaneOpenShellArgs::new();
        a.cwd = cwd.map(str::to_owned);
        a.command = command.map(str::to_owned);
        a.tab = tab.map(str::to_owned);
        let v: Value = self.run(a).await?;
        serde_json::from_value(v)
            .map_err(|e| jonggrang_sdk::Error::Protocol(format!("pane_open_shell result: {e}")))
    }

    /// `pane_write` (0.53, control): `data` to the pane's pty exactly as a
    /// terminal emits it (`\r` is Enter, `\u{3}` ctrl+c, escape sequences as
    /// is). Longer text goes in several calls of at most
    /// [`PANE_WRITE_MAX`] bytes, split on character boundaries.
    ///
    /// Sent base64, never utf8: jg-mcp 0.53 trims utf8 `data` before its
    /// emptiness check, so a lone `\r`, space or tab was refused "missing
    /// required argument `data`" (API_GAPS #51).
    pub async fn pane_write(&self, pane: &str, data: &str) -> Result<()> {
        let mut rest = data;
        while !rest.is_empty() {
            let mut cut = rest.len().min(PANE_WRITE_MAX);
            while !rest.is_char_boundary(cut) {
                cut -= 1;
            }
            let (chunk, tail) = rest.split_at(cut);
            self.run(PaneWriteArgs::new(base64(chunk.as_bytes()), pane).encoding(WriteEncoding::Base64)).await?;
            rest = tail;
        }
        Ok(())
    }

    /// `pane_write` of raw bytes (base64 on the wire), in calls of at most
    /// [`PANE_WRITE_MAX`] bytes.
    pub async fn pane_write_bytes(&self, pane: &str, data: &[u8]) -> Result<()> {
        for chunk in data.chunks(PANE_WRITE_MAX) {
            self.run(PaneWriteArgs::new(base64(chunk), pane).encoding(WriteEncoding::Base64)).await?;
        }
        Ok(())
    }

    /// `pane_resize` (0.53, control): sizes a pane this connection owns to
    /// `cols` x `rows` (candi stops sizing it from its layout until it
    /// closes). Any other pane is refused (shared with the local UI).
    pub async fn pane_resize(&self, pane: &str, cols: u64, rows: u64) -> Result<Value> {
        self.run(PaneResizeArgs::new(cols, pane, rows)).await
    }

    /// `pane_close`: no confirm for a pane this connection owns (0.53);
    /// another shell pane asks the host user in control mode.
    pub async fn pane_close(&self, pane: &str) -> Result<String> {
        self.run(PaneCloseArgs::new(pane)).await
    }
}
