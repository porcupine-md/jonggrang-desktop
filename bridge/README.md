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
jonggrang-sdk = { git = "https://github.com/porcupine-md/jonggrang", rev = "625211c56950bf5e39168df143ed86881796b58f" } # v0.47.0
```

The same rev is used by `spikes/mobile-sdk/Cargo.toml`. To bump it, change
`rev` in both, then refresh the lockfiles:

```sh
cargo update -p jonggrang-sdk --manifest-path bridge/Cargo.toml
(cd app/ext/jonggrang-native && cargo update -p jonggrang-sdk)
(cd spikes/mobile-sdk && cargo update -p jonggrang-sdk)
```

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
