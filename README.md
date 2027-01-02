# Jonggrang (native client)

A native client for [jonggrang](https://github.com/porcupine-md/jonggrang) teams, built with
[NSH](https://nsh.dev). It targets macOS, Linux, iOS and Android.

- **Desktop** (window width of 1024pt or more) is a real native desktop app, in the spirit of Rex
  for Mac and the herdr desktop app. It has a toolbar and menu bar, a sidebar with Inbox and
  Machines > Projects > Agents, each agent's live pane in native tabs and splits, an inspector for
  task, leases and memory, and full Board, Files and Memory views. Everything works with the mouse;
  Cmd/Ctrl+K and the platform shortcuts speed it up, and candi's ctrl+b keys are an optional
  layer. The candi terminal UI is never rendered; only a pane's own content goes into a
  `Terminal` widget.
- **Mobile** works as a remote control for your agents, in the style of Rex and herdr mobile. It
  opens on an inbox of agents, sorted so the ones that need you come first. You work in one pane
  at a time, full screen, and the board, files and machines are in bottom tabs.

The client talks to a host running `jonggrang tunnel up`, over iroh (QUIC p2p) or the lite
transport. It does not use ssh port forwarding.

## Status

This is early work. What exists today:

- `app/`: the NSH app shell (mixed TSX + Rust), with a responsive layout and theme tokens. It does
  not connect to a host yet.
- `bridge/`: `jg-bridge`, a Rust crate over `jonggrang-sdk`. It handles pairing, a reconnecting
  connection, typed snapshot calls and actions, and an event subscription. It is tested with a mock
  transport, and you can try it against a real host with the `probe` example.
- `spikes/mobile-sdk/`: a spike that shows `jonggrang-sdk` builds for iOS and Android.
- `docs/design/`: the UI spec. Mockups go in `design/` (Pencil files).

The SDK and operator API do not yet offer everything a fully native UI needs (for example, a live
output stream per pane, or layout geometry). [`bridge/API_GAPS.txt`](bridge/API_GAPS.txt) lists
these gaps.

## Requirements

- The **nsh CLI** (v0.12.0, pinned to match the `nsh-*` crates in `app/ext/`):
  `curl -fsSL https://nsh.dev/install.sh | sh`. Use the installer rather than `cargo install
  nsh-cli`, because the crate ships the CLI without the runtimes.
- **Rust**, stable, through rustup. iOS and Android builds also need their rustup targets; see
  [docs/spikes/mobile-sdk.md](docs/spikes/mobile-sdk.md).
- **Linux**: glibc 2.39 or newer, **GTK 4.14 or newer**, and `libgtk-4-dev` and `clang` to build.
- **macOS / iOS**: Xcode. **Android**: the NDK (r28c was used in the spike).
- **The bridge**: `bridge/Cargo.toml` takes `jonggrang-sdk` from a pinned public git rev, because
  the SDK is not on crates.io yet (see `bridge/README.md` for a local SDK override).

## Repo layout

```text
app/          NSH app: App.tsx (entry), App.test.tsx, theme.json, nsh.json,
              ext/jonggrang-native/ (the app's Rust crate, an nshm)
bridge/       jg-bridge crate over jonggrang-sdk (no UI code); API_GAPS.txt
spikes/       throwaway spikes (mobile-sdk: the SDK on iOS/Android)
docs/         nsh-notes.md (NSH toolchain notes), design/ (UI spec), spikes/ (spike reports)
design/       Pencil mockups (.pen; open them only through the Pencil tools)
```

## Build, run, test

### App (`app/`)

```sh
cd app
nsh test                     # cargo test of ext/ crates + headless TSX tests (App.test.tsx)
nsh check                    # cargo check + TypeScript type check
nsh run                      # dev window with hot reload; --target ios|android|macos|linux|web
nsh package --target linux   # or macos, ios, android
```

The first `nsh test` or `nsh check` takes about 3 minutes, and `app/target/` grows to several GB.
Warm runs are quick. On a machine without a display, run `GDK_BACKEND=x11 xvfb-run -a nsh run`.
[docs/nsh-notes.md](docs/nsh-notes.md) has more detail.

### Mobile (top-level `Makefile`)

```sh
make doctor          # OK / MISSING per tool the iOS and Android builds need, with install hints
make setup-android   # rustup add the Android targets (setup-ios: the iOS ones)
make android         # nsh package --target android in app/ (debug-signed .apk)
make ios             # nsh package --target ios-simulator (IOS_TARGET=ios for devices; macOS only)
make run-android     # or run-ios: nsh run with hot reload on a device / emulator / simulator
```

Android needs `ANDROID_HOME` set to an Android SDK with platform-tools, build-tools and the NDK
under `$ANDROID_HOME/ndk/`. iOS needs macOS with Xcode; on Linux, `make doctor` skips the iOS
checks. Pass extra nsh flags with `NSH_FLAGS=...`, for example `make android NSH_FLAGS=--abi=x86_64`.
`make help` lists every target. Packages go to `app/.nsh/out/`.

### Bridge (`bridge/`)

```sh
cd bridge
cargo test                   # unit + integration tests against MockTransport
cargo run --example probe -- machines
```

## CI / releases

[`.github/workflows/build.yml`](.github/workflows/build.yml) runs on pushes to `main`, on pull
requests, on `v*` tags and by hand (workflow_dispatch).
It has two build jobs:

- **linux** (ubuntu-24.04): `cargo test --locked` in `bridge/`, `nsh check && nsh test` in `app/`,
  then `nsh package --target linux` as `.tar.gz`, `.deb` and `.AppImage` (the AppImage needs
  `icon` in `app/nsh.json`; it is skipped with a warning until the app has one).
- **macos**: a universal (Apple silicon + Intel) `.app`, shipped as a `.dmg`. It is
  **signed** with the Developer ID certificate whenever the secrets are present. On `v*` tags and
  manual runs it is also **notarized** and stapled (the `.app` and the `.dmg`). Fork PRs, which have
  no secrets, build unsigned.

Both jobs upload their bundles as workflow artifacts. iOS and Android are not built in CI yet.

The macOS job uses these repository secrets:

| Secret | What it is |
|---|---|
| `APPLE_CERTIFICATE` | the Developer ID Application certificate, a `.p12` encoded as base64 |
| `APPLE_CERTIFICATE_PASSWORD` | the `.p12` password |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: <name> (<team id>)` |
| `APPLE_ID` | the Apple ID used to notarize |
| `APPLE_PASSWORD` | an app-specific password for that Apple ID (appleid.apple.com) |
| `APPLE_TEAM_ID` | the Apple developer team ID |

To cut a release, bump `version` in `app/nsh.json`, commit, then push a tag:

```sh
git tag v0.3.0 && git push origin v0.3.0
```

The `release` job then creates the GitHub release with the `.dmg`, `.deb`, `.AppImage` and
`.tar.gz`; it fails when the tag is not `v` + the `app/nsh.json` version. The build number is the
workflow run number.

## Pairing with a host

On the host (the machine that runs the jonggrang team):

```sh
jonggrang tunnel up          # start the tunnel daemon (--service to install it as a user service)
jonggrang tunnel pair        # prints a ticket, a one-time code (valid 10 min) and a QR code
                             # (--mode read-only|control|full, default control; --lite for lite devices)
```

On the client, use the ticket and code. The app has no pairing screen yet, so for now pair through
the bridge's probe example:

```sh
cd bridge
cargo run --example probe -- pair <ticket> <code> [label]
cargo run --example probe -- pair-uri 'jonggrang://pair?…' [label]
cargo run --example probe -- <machine> [project]       # snapshot, then stream events
```

After you run `tunnel pair`, approve the device on the host when it asks. The probe uses
jonggrang's own tunnel dir, so it acts as the same device as `jonggrang tunnel join`. Set
`JG_BRIDGE_DIR=<dir>` to keep a separate device. In the app, phones will pair by scanning the QR
code, which holds a `jonggrang://pair` URI.

## Docs

- [docs/design/README.md](docs/design/README.md): UI spec (principles, breakpoints, desktop and mobile)
- [docs/design/tokens.md](docs/design/tokens.md): colours, type, spacing, status glyphs
- [docs/design/screens.md](docs/design/screens.md): the API call or event behind each widget
- [docs/nsh-notes.md](docs/nsh-notes.md): NSH install, commands, styling, testing, gotchas
- [docs/spikes/mobile-sdk.md](docs/spikes/mobile-sdk.md): building jonggrang-sdk for iOS and Android
- [bridge/API_GAPS.txt](bridge/API_GAPS.txt): what the SDK and operator API are missing for a native UI
- [AGENTS.md](AGENTS.md): conventions for agents working in this repo
