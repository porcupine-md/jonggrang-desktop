# jg-bridge

UI-agnostic async bridge over `jonggrang-sdk` for the native app
(`app/ext/jonggrang-native` wraps it). Its own cargo workspace; test with
`cargo test --manifest-path bridge/Cargo.toml` (mock transport only, never a
live host; the stdio tests run a fake operator server,
`tests/fixtures/fake_operator.py`, so they need `python3`).

## Transports

A `Connection` reaches a host in one of four ways (`TransportKind`):

| kind | how | saved where | transport |
|---|---|---|---|
| `iroh` | paired by ticket / `jonggrang://pair` | jonggrang's tunnel dir (`machines.json`) | `SdkTransport` |
| `lite` | paired over TCP/WebSocket + Noise | the app dir | `SdkTransport` |
| `ssh` | `ssh -T -a -x -o BatchMode=yes -o ServerAliveInterval=15 <target> 'sh -lc …jonggrang mcp --operator'` | `stdio-machines.json` in the app dir | `StdioTransport` |
| `local` | `jonggrang mcp --operator` on this computer | `stdio-machines.json`, or the built-in "This computer" | `StdioTransport` |

`Bridge::add_ssh_machine(target, label, session)` / `add_local_machine(label,
session)` save the stdio ones; `machines`, `rename`, `forget`, `connection` and
`connect_once` treat every kind alike (`MachineEntry.kind` / `.target` /
`.session`). `Bridge::saved_ssh_machines()` lists `jonggrang machine list
--json` of this computer, to suggest targets.

Candi session, like `jonggrang attach --remote <target> -s S`:

- A stdio machine may name a candi session. The command then gets
  `--session S` (`jonggrang mcp --operator --session S`), which scopes the
  candi tools to that session. Over ssh, `S` is shell-quoted twice, once for
  `sh -lc` and once for the remote login shell (`ssh_remote_command`,
  `shell_quote`). `check_session` trims it, treats a blank value as none,
  and refuses control characters, a leading `-` and names over 128 bytes.
- Unset (the default) passes no `--session`, so the host picks:
  `$CANDI_SESSION`, else `default`. The bridge never guesses. `attach`
  defaults to the session `up` recorded for a project, but an operator
  machine is not tied to one project, so the bridge cannot know that
  session.
- `Bridge::set_machine_session(machine, session, live)` saves it. It saves
  the built-in "This computer" too, and refuses iroh/lite machines. When
  `live` is a `Connection` to that machine (`Connection::machine()`, set by
  `Bridge::connection`) and is not stopped, it reconnects through the FSM.
  The stdio connector reads the machine's command from the store on every
  dial, so the new child runs in the new session.
- The session is stored as `session` next to each machine in
  `stdio-machines.json`, and left out when unset. Stores written before the
  field existed still load.

`StdioTransport` (desktop only; on iOS/Android it fails with `[unsupported]`):

- Newline-delimited JSON-RPC on the child's stdin/stdout; concurrent
  requests matched by id. Non-JSON stdout lines (a chatty login shell) are
  skipped.
- `initialize` offers `capabilities.experimental["jonggrang/events"]`. A 0.52
  host (its reply advertises `jonggrang/pane` streams: `StdioTransport::concurrent`)
  answers concurrently: `events_wait` stays on the one child, a dropped call
  sends `notifications/cancelled`, `Remote::subscribe` / native `next_events`
  use pushed events (`events/subscribe`; native keeps one live feed and may
  return a `push:N` cursor token) and `Remote::pane_stream` uses
  `pane/subscribe` / `pane/output`.
- Older hosts answer one process's requests in order: `events_wait` runs in
  a second child, started on first use; no push, and `Remote::pane_stream`
  fails with `VersionMismatch` (`is_unsupported`) so the app polls `pane_read`.
- 0.52 lease requests: `Remote::lease_requests` / `lease_release` /
  `lease_keep` (native `lease_requests`, `lease_release`, `lease_keep`).
- 0.53 (`Features::shell` / `ping` / `v053`): the interactive terminal
  `Remote::pane_open_shell` / `pane_write` (text) or `pane_write_bytes`
  (both base64 on the wire, API_GAPS #51; 64 KiB calls) / `pane_resize` / `pane_close` (native
  `pane_open_shell`, `pane_write`, `pane_resize`, `pane_close`; owned panes
  need no confirm), `Remote::host_ping` (native `ping`: `{rtt_ms,
  server_time_ms, version, via}`, `host_info` on older hosts),
  `Event::Project` (`project.opened` / `project.closed`), typed results
  (the SDK's `FilesList`, `GitStatus`, `HostInfo`, `Session*` …
  re-exported) and error codes: `Error::code()` is the stable `data.code`,
  `Error::Tool::detail` the finer one; the native module's `[kind]` prefix
  is the finer one when the app knows it (`project_ambiguous`), else the
  stable one mapped (`invalid_args` -> `bad_argument`, `busy` ->
  `rate_limited`, `internal` / `not_running` -> `failed`, `conflict` ->
  `refused`). The stdio transport reads `data.code` itself.
- The local binary: an override (`Bridge::with_jonggrang_path`), else
  `jonggrang` on `PATH`, else `~/.local/bin/jonggrang`. On the ssh host the
  remote command tries `PATH` (login shell), then `~/.local/bin`.
- SSH never forwards the agent, X11 or ports and never asks for a password
  (BatchMode). The mode is what `initialize` grants (control by default).
- Failures carry a `[code]` at the start of the message (`stdio_code`),
  with the stderr tail:

| code | when | `Error` | connection |
|---|---|---|---|
| `ssh_missing` | no ssh binary | `Invalid` | retries |
| `ssh_host_key` | exit 255, host key unknown/changed | `NotPaired` | stops (accept the key with `ssh` in a terminal) |
| `ssh_auth` | exit 255, key refused | `NotPaired` | stops |
| `unreachable` | exit 255 otherwise, or no `initialize` in 30 s | `Unreachable` | retries |
| `jonggrang_missing` | exit 127 / not found | `Refused` | retries |
| `jonggrang_old` | no `mcp --operator`, or an unknown MCP version | `VersionMismatch` | stops |
| `startup` | 0.54+: the operator's own `{"jonggrang_error": {code, message, hint}}` stderr line (exit 80-88), as `[startup] <code>: <message> (hint: <hint>)`; checked before the rows above | `VersionMismatch` for code `version`, else `Refused` | stops / retries with backoff |
| `exited` | the child ended | `Closed` | reconnects |

## SDK version

`jonggrang-sdk` comes from git, pinned to a public rev:

```toml
jonggrang-sdk = { git = "https://github.com/porcupine-md/jonggrang", rev = "feaa00c6fe870f4584ba3a13b2bce225dc63322c" } # v0.54.0 tag
```

The v0.54.0 tag is `feaa00c6`.
`spikes/mobile-sdk/Cargo.toml` should use the same rev (it still names the
0.48 rev `4a5dd289` until a task that leases it bumps it). To bump it,
change `rev` in both, then refresh the lockfiles:

```sh
cargo update -p jonggrang-sdk --manifest-path bridge/Cargo.toml
(cd app/ext/jonggrang-native && cargo update -p jonggrang-sdk)
(cd spikes/mobile-sdk && cargo update -p jonggrang-sdk)
```

## Panes across sessions (0.51)

`Remote::pane_sessions()` reads `tools/list` once per connection
(`Transport::tools`: `pane_list`'s input schema has `all_sessions`); it is also
`Features::pane_sessions` (native `agentFeatures().pane_sessions`).
`Remote::panes()` (native `panes()` with no workspace, and `snapshot`) is
`pane_list {all_sessions: true}` there, else the own session's list;
`pane_list` itself stays unscoped (with `project` a 0.51 host lists only that
session; `all_sessions` with `project` is refused). Pane tools (`pane_read`,
`pane_send`, `pane_keys`, `pane_zoom`, ...) are in `PROJECT_TOOLS`: they carry
the scoped project, so a bare id means the project's session; a qualified
`<session>/<pane>` wins; a 0.50 host ignores the argument. `EventFilter.session`
watches another session's candi events. The store keys panes by
`qualified_id`, qualifies team_status's bare agent `pane` with the project's
session and the own session's event / confirm pane ids with the connection's.
Layouts (`layout_get`, `split_resize`) cover the own session only and name
panes by bare id: the store qualifies their `panes`, tree leaves,
`focused_pane` and `zoomed` the same way, so host tabs and splits match
`panes()`. Every pane tool, `split_resize` included, takes either form.
`cargo run --example sessions_probe -- <root> <root>...` is the real-host
check: one local operator connection, no session switch; for each project it
finds the lead the store's way, reads its pane and `agent_transcript`
(`PROBE_PROMPT=1` prompts each lead first, so each transcript has its own
text), and fails when one shows another project's.

## Operator tools (0.49: 85)

`jonggrang mcp --operator` on a 0.49 host lists 85 tools. New since 0.48:
`peer_log`, `link_list` and `link_send` (peer addresses only), and an
optional `project` on `peer_list`. The bridge wraps `gate_log`
(`Remote::gate_log`, new to the bridge in 0.49). Every other tool works
through `Remote::call(name, args)` over any transport; these have no
typed wrapper yet:

`project_open`, `project_clone`, `project_new`, `team_up`, `team_down`,
`session_move`, `task_revert`, `task_import`, `team_get`, `team_set`,
`board_hide`, `board_show`, `compact`, `branch`, `workspace_close`,
`tab_create`, `pane_split`, `pane_close`, `notify`, `notifications`,
`peer_list`, `peer_log`, `link_list`, `link_send`, `peer_status`,
`tunnel_status`, `tunnel_devices`, `autostart_status`, `disk_status`,
`settings_get` (`report`, `pane_zoom`, `pane_focus`, `tab_focus`,
`workspace_focus` and `layout_apply` are wrapped in the native module).

The v4 desktop (design/v4-SPEC.md §5) uses: `agent_prompt`, `pane_send`,
`pane_keys` (`is_valid_key` takes the host's aliases and any case, so
`Escape` and `1`/`2`/`3` pass), `pane_read {screen}`, `review_list` /
`review_approve` / `review_reject {reason}`, `task_retry`, `task_cancel`,
`task_get` (deps, accept; gate output via `gate_log`), `diff` /
`git_diff` (paged), `git_status`, `memory_search`, `pending_confirms`,
`mark_seen`, and the 0.50 agent API below. What the API lacks is the OPEN
items of API_GAPS.txt.

## Agent API (0.50, `agents.rs`)

0.50 adds, with no protocol version change (so detect it from `tools/list`):

| host | bridge | native (`Jg.`) |
|---|---|---|
| `agent_transcript {agent, after, limit}` | `Remote::agent_transcript` -> SDK `TranscriptPage` | `agentTranscript(agent, after?, limit?)` |
| `agent_prompt {queue, answer}` -> `{queued, queued_id, position}` | `Remote::agent_prompt_with(agent, text, &PromptOptions)` | `agentPrompt(agent, text, wait?, queue?, answer?)` |
| `agent_prompt_list` / `_cancel {id}` / `_send_now {id, interrupt}` | `Remote::agent_prompt_list` / `agent_prompt_cancel` / `agent_prompt_send_now` | `agentPromptList(agent?)`, `agentPromptCancel(id)`, `agentPromptSendNow(id, interrupt?)` |
| `agent_interrupt {agent}` | `Remote::agent_interrupt`; `Remote::interrupt_agent(agent, pane)` falls back to `pane_keys [esc]` | `agentInterrupt(agent, pane?)` |
| `harness_status` | `Remote::harness_status` -> SDK `HarnessList` | `harnessStatus()` |
| `host_info.path`, `.harnesses` | `HostInfo::path`, `HostInfo::harnesses` | `hostInfo()` |
| `team_status` agents `state`, `state_since`, `needs_input {text, answer_keys}`, `context_tokens`, `context_budget` | SDK `AgentSummary` fields | `teamStatus()` |
| events `agent.state`, `agent.prompt`, `agent.transcript` | `Event::AgentState` (+ `apply_agent_state`), `Event::AgentPrompt`, `Event::AgentTranscript` | `nextEvents` `type: agent_state / agent_prompt / agent_transcript` |

`Remote::features()` (native `agentFeatures()`) reads `tools/list` once:
`{transcript, agent_state, prompt_queue, interrupt, harness_status}`, all
false on a 0.49 host. `agent_state` has no tool of its own; it shipped with
`agent_transcript`, which is the marker. On a 0.49 host keep the fallbacks:
the pane parsers below, the app's own prompt queue (send `agentPrompt`
without `queue`/`answer`: the bridge only puts them on the wire when set)
and `pane_keys [esc]`. The three agent events used to decode as ledger
`agent.*` events; `agent.transcript` has no ledger delta and would have
re-fetched the board on every transcript write.

## Terminal parsers (`screen.rs`)

For 0.49 hosts and harnesses whose log the host cannot read
(`agent_transcript` answers `supported: false`: pi, opencode), two pure
functions read a pane's plain text (exported by the native module as
`detectNeedsInput` / `parseTranscript`, JSON out):

- `detect_needs_input(screen, harness) -> Option<NeedsInput>`: the Claude
  Code permission box (title, command, reason, options `1`/`2`/`3`),
  numbered choices under a question, `(y/n)` prompts, and a question
  ending the last message while the agent is idle (no spinner, Claude's
  empty input box). Answer with `pane_keys [key]`; Stop is `pane_keys
  ["esc"]`.
- `parse_transcript(scrollback, harness) -> Vec<Item>`: `user`,
  `assistant`, `tool` (Claude `● Name(target)` + `⎿` lines; pi `$ cmd`,
  `write path`, `✓ tool {…}`; lines / added / removed / exit code),
  `activity` (Claude's collapsed `Read 1 file, ran 6 shell commands`),
  `status` (model, tokens, context, elapsed, working) and `raw`.

Fixtures are in `tests/fixtures/screens/` (see its README.txt: real
sanitized captures plus `*.synthetic.*` samples for prompts no live agent
showed). `cargo run --example screen_probe -- <harness> <file>...` runs
both over captured text (`RAW=1` lists the raw items). Capture with the
operator's `pane_read` only: never type into an agent's pane.

## Local SDK override

To build against a local checkout of jonggrang (SDK development), add a
`[patch]` to a `.cargo/config.toml` at the repository root. That file is
gitignored, so the override never reaches a commit, CI or another machine:

```toml
# jonggrang-desktop/.cargo/config.toml
[patch."https://github.com/porcupine-md/jonggrang"]
jonggrang-sdk = { path = "/path/to/jonggrang/crates/jonggrang-sdk" }
jonggrang-sdk-core = { path = "/path/to/jonggrang/crates/jonggrang-sdk-core" }
```

Cargo reads config files from the current directory up, so the override
applies to `bridge/`, `app/ext/jonggrang-native` (also under `nsh`) and
`spikes/mobile-sdk`. Patching rewrites `Cargo.lock` sources: don't commit lock
changes made while the override is on. Remove the file to go back to the
pinned rev.
