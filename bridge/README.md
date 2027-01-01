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
- The operator server answers one process's requests in order, so
  `events_wait` runs in a second child, started on first use.
- No push events and no pane stream: `Remote::subscribe` long-polls
  `events_wait` (the host holds each poll up to its timeout), and
  `Remote::pane_stream` fails with `VersionMismatch` (`is_unsupported`; not
  reported as a lost connection) so the app polls `pane_read`.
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
| `exited` | the child ended | `Closed` | reconnects |

## SDK version

`jonggrang-sdk` comes from git, pinned to a public rev:

```toml
jonggrang-sdk = { git = "https://github.com/porcupine-md/jonggrang", rev = "e9ebc36be7431e2ff7448c16bbaf8022d20ff2f1" } # v0.49.0
```

`spikes/mobile-sdk/Cargo.toml` should use the same rev (it still names the
0.48 rev `4a5dd289` until a task that leases it bumps it). To bump it,
change `rev` in both, then refresh the lockfiles:

```sh
cargo update -p jonggrang-sdk --manifest-path bridge/Cargo.toml
(cd app/ext/jonggrang-native && cargo update -p jonggrang-sdk)
(cd spikes/mobile-sdk && cargo update -p jonggrang-sdk)
```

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
`mark_seen`. What the API lacks is API_GAPS.txt items 31-37.

## Terminal parsers (`screen.rs`)

Until the host has `agent_transcript` and a needs-input state, two pure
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
