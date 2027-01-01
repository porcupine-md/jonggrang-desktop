//! The 0.50 agent tools: structured transcripts, the host's prompt queue,
//! interrupt and harness status. Agent state (`state`, `state_since`,
//! `needs_input`, `context_tokens`, `context_budget`) arrives on
//! `team_status` agents ([`jonggrang_sdk::api::AgentSummary`]) and as
//! `agent.state` events ([`crate::Event::AgentState`]).
//!
//! A 0.49 host lists none of these tools: check [`Remote::features`] once per
//! connection and fall back to the pane parsers ([`crate::parse_transcript`],
//! [`crate::detect_needs_input`]), the app's own prompt queue and `pane_keys`
//! esc.

use jonggrang_sdk::api::{
    AgentInterruptArgs, AgentPromptArgs, AgentPromptCancelArgs, AgentPromptListArgs,
    AgentPromptSendNowArgs, AgentTranscriptArgs, HarnessList, HarnessStatusArgs, PromptQueue,
    PromptResult, TranscriptPage,
};
use jonggrang_sdk::{Error, Result, Value};
use serde::{Deserialize, Serialize};

use crate::remote::Remote;
use crate::tools::is_unsupported;

/// What this host offers of the 0.50 agent API, from its `tools/list`
/// ([`Remote::features`]). All false on a 0.49 host.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Features {
    /// `agent_transcript` and `agent.transcript` events.
    pub transcript: bool,
    /// `team_status` agents carry `state` / `needs_input` and the host emits
    /// `agent.state`. Not a tool of its own: it shipped with
    /// `agent_transcript` (0.50), so that is the marker.
    pub agent_state: bool,
    /// `agent_prompt` takes `queue` / `answer`; `agent_prompt_list` (and, in
    /// control mode, `agent_prompt_cancel` / `agent_prompt_send_now`).
    pub prompt_queue: bool,
    /// `agent_interrupt` (control).
    pub interrupt: bool,
    /// `harness_status` (and `host_info.path` / `harnesses`).
    pub harness_status: bool,
    /// 0.51: panes of every candi session in scope ([`Remote::pane_sessions`]):
    /// `pane_list {all_sessions}`, `session` / `qualified_id` on panes,
    /// pane tools taking `<session>/<pane>` or `project`. Not a tool name:
    /// read from `pane_list`'s input schema.
    #[serde(default)]
    pub pane_sessions: bool,
    /// 0.53: the interactive terminal (`pane_open_shell`, `pane_write`,
    /// `pane_resize`: [`Remote::pane_open_shell`]). Control and full mode.
    #[serde(default)]
    pub shell: bool,
    /// 0.53: the `ping` tool ([`Remote::host_ping`]); without it the
    /// latency check times `host_info`.
    #[serde(default)]
    pub ping: bool,
    /// 0.53: structured error codes (`data.code`), `project.opened` /
    /// `project.closed` events and the `pane.process` shape without
    /// `exit_code`. Marked by `ping`, which shipped with them.
    #[serde(default)]
    pub v053: bool,
}

impl Features {
    /// From the host's tool names.
    pub fn from_tools<S: AsRef<str>>(names: &[S]) -> Features {
        let has = |t: &str| names.iter().any(|n| n.as_ref() == t);
        Features {
            transcript: has("agent_transcript"),
            agent_state: has("agent_transcript"),
            prompt_queue: has("agent_prompt_list"),
            interrupt: has("agent_interrupt"),
            harness_status: has("harness_status"),
            pane_sessions: false,
            shell: has("pane_open_shell"),
            ping: has("ping"),
            v053: has("ping"),
        }
    }
}

/// How `agent_prompt` delivers ([`Remote::agent_prompt_with`]).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromptOptions {
    /// Queue it on the host (0.50). `None`: the host's default, which is to
    /// queue while the agent is working or needs input.
    #[serde(default)]
    pub queue: Option<bool>,
    /// It answers the agent's question: delivered while it needs input (0.50).
    #[serde(default)]
    pub answer: Option<bool>,
    /// Seconds to wait for the agent's reply (typed prompts only).
    #[serde(default)]
    pub wait: Option<u64>,
}

impl Remote {
    /// Which 0.50 agent tools the host lists for this device.
    pub async fn features(&self) -> Result<Features> {
        let mut f = Features::from_tools(&self.tool_names().await?);
        f.pane_sessions = self.pane_sessions().await?;
        Ok(f)
    }

    /// `agent_transcript` (0.50): one page of `agent`'s harness log, oldest
    /// first. Pass the page's `cursor` back as `after` for what came next
    /// (`None`: from the start). `supported: false` for a harness without a
    /// readable log (pi, opencode): parse the pane then.
    pub async fn agent_transcript(
        &self,
        agent: &str,
        after: Option<&str>,
        limit: Option<u64>,
    ) -> Result<TranscriptPage> {
        let mut a = AgentTranscriptArgs::new(agent);
        a.after = after.map(str::to_owned);
        a.limit = limit;
        self.run(a).await
    }

    /// `agent_prompt` with the 0.50 queue options. A queued prompt returns
    /// `queued: true` with `queued_id` and `position`. Leave `queue` and
    /// `answer` unset for a host without [`Features::prompt_queue`].
    pub async fn agent_prompt_with(
        &self,
        agent: &str,
        text: &str,
        how: &PromptOptions,
    ) -> Result<PromptResult> {
        let mut a = AgentPromptArgs::new(agent, text);
        a.queue = how.queue;
        a.answer = how.answer;
        a.wait = how.wait;
        self.run(a).await
    }

    /// `agent_prompt_list` (0.50): the waiting prompts, of one agent or all.
    pub async fn agent_prompt_list(&self, agent: Option<&str>) -> Result<PromptQueue> {
        let mut a = AgentPromptListArgs::new();
        a.agent = agent.map(str::to_owned);
        self.run(a).await
    }

    /// `agent_prompt_cancel` (0.50, control).
    pub async fn agent_prompt_cancel(&self, id: u64) -> Result<Value> {
        self.run(AgentPromptCancelArgs::new(id)).await
    }

    /// `agent_prompt_send_now` (0.50, control): first in line; with
    /// `interrupt`, esc is pressed before it is typed.
    pub async fn agent_prompt_send_now(&self, id: u64, interrupt: bool) -> Result<Value> {
        let mut a = AgentPromptSendNowArgs::new(id);
        a.interrupt = interrupt.then_some(true);
        self.run(a).await
    }

    /// `agent_interrupt` (0.50, control): esc in the agent's pane.
    pub async fn agent_interrupt(&self, agent: &str) -> Result<Value> {
        self.run(AgentInterruptArgs::new(agent)).await
    }

    /// Stop: esc in `agent`'s pane, in the candi session that runs the
    /// scoped project.
    ///
    /// - 0.51 host ([`Remote::pane_sessions`]) with a project in scope: the
    ///   agent's pane from the project's `team_status`, then `pane_keys [esc]`
    ///   with that bare id plus `project` (the host resolves it in the
    ///   project's session). `agent_interrupt` is not used there: the host
    ///   presses esc in the operator's own session (API_GAPS 48), which fails
    ///   with "candi is not running" or hits another team's pane.
    /// - Else [`Remote::agent_interrupt`], or on a host without it (0.49)
    ///   `pane_keys [esc]` into `pane` when one is given.
    ///
    /// Returns `{interrupted, agent, name, pane}` as `agent_interrupt` does.
    pub async fn interrupt_agent(&self, agent: &str, pane: Option<&str>) -> Result<Value> {
        if self.project().is_some() && self.pane_sessions().await? {
            return self.interrupt_in_project(agent).await;
        }
        match self.agent_interrupt(agent).await {
            Err(e) if is_unsupported(&e) => match pane {
                Some(p) => Ok(Value::String(self.pane_keys(p, &["esc"]).await?)),
                None => Err(e),
            },
            r => r,
        }
    }

    async fn interrupt_in_project(&self, agent: &str) -> Result<Value> {
        let board = self.team_status().await?;
        let a = board
            .agents
            .iter()
            .find(|a| a.id == agent || a.name == agent)
            .ok_or_else(|| Error::Tool {
                tool: "agent_interrupt".into(),
                message: format!("unknown agent {agent}"),
                code: Some("not_found".into()),
                detail: None,
            })?;
        let gone = a.status.as_deref() == Some("gone");
        let pane = a.pane.clone().filter(|p| !p.is_empty() && !gone).ok_or_else(|| Error::Tool {
            tool: "agent_interrupt".into(),
            message: format!("agent {} has no pane (gone or not started)", a.name),
            code: Some("not_running".into()),
            detail: None,
        })?;
        self.pane_keys(&pane, &["esc"]).await?;
        Ok(serde_json::json!({"interrupted": true, "agent": a.id, "name": a.name, "pane": pane}))
    }

    /// `harness_status` (0.50): per harness installed, path, version and
    /// `logged_in` (`true`, `false` or `"unknown"`).
    pub async fn harness_status(&self) -> Result<HarnessList> {
        self.run(HarnessStatusArgs::new()).await
    }
}
