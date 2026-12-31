# AGENTS.md: Jonggrang native client

Conventions for agents working in this repo. Start with [README.md](README.md) for what the project
is. Then read [docs/nsh-notes.md](docs/nsh-notes.md) before you touch `app/`, and
[docs/design/](docs/design/README.md) before you build any UI.

## Project

A native jonggrang client built with NSH (https://nsh.dev) for macOS, Linux, iOS and Android.

- Desktop (1024pt or wider) is a real native desktop app in the style of Rex for Mac and herdr:
  toolbar, menu bar, source-list sidebar (Inbox, Machines > Projects > Agents), agent views in
  native tabs and splits, an inspector, Cmd/Ctrl+K and platform shortcuts. It does not copy the
  candi TUI; candi's ctrl+b keys are an optional layer.
- Tablet (640 to 1023pt) is the desktop model with the sidebar as an overlay and one main view.
- Mobile (under 640pt) has bottom tabs and is a remote control for agents, like Rex and herdr mobile.

Everything is drawn with native NSH components. Never render candi's terminal UI (the `term`
stream). Only a pane's own content goes into a `Terminal` widget.

```text
app/                    NSH mixed app (TSX + Rust)
  App.tsx               entry: mounts the Window and the shell
  src/store/            client store over the native module (signals, event loop, pollers, mock backend)
  src/ui/               themed, reusable components: plain props, no store imports
  src/shell/            responsive navigation shell (desktop window / tablet / mobile tabs)
  src/screens/<name>/   screens (inbox, board, files, machines, panes, overlays)
  ext/jonggrang-native/ the app's Rust nshm, which wraps bridge/
  theme.json            design tokens (light + dark)
bridge/                 jg-bridge: async, UI-agnostic layer over jonggrang-sdk
spikes/                 throwaway spikes; never imported by app/ or bridge/
docs/design/            UI spec: README.md, tokens.md, screens.md
design/                 Pencil mockups (.pen): use the Pencil MCP tools only, never Read/Grep them
```

Some of these directories (`src/store`, `src/ui`, `src/shell`, `src/screens`) are created by tasks
that have not finished yet. Follow this layout when you add them.

## NSH TSX style

- Use `signal(v)` for state: call it to read (`sel()`) and `.set()` to write. Use the `Each` and `If`
  globals for lists and conditionals; `Each` children receive accessors (`s().id`).
- Put all text inside `<Text>` and always give it a `text-*` colour class (the default is black 14pt).
  A bare string inside a `<View>` is a build error.
- Style with Tailwind classes in `class=`. Flex direction defaults to **column**. Lengths are in
  points. Breakpoints use **window** width: `hidden md:flex`, `lg:` for the desktop layout.
- After adding classes, read the `nsh build` / `nsh check` output: an unknown class is only a
  warning (`unknown class '…'`), and it renders as nothing.
- Give every element that a test touches a `testID` (kebab-case, e.g. `side-machines`, `bottombar`).
- `Tabs`/`Tab` from `nsh/base` are headless: the app owns selection
  (`selected={sel() === id}` and `onPress`).
- Import fonts for their side effect (`import "./assets/fonts/X.ttf";`), one file per weight.
  TypeScript drops an import whose value is unused.
- Names: components and their files `PascalCase.tsx`, other modules `camelCase.ts`, constants
  `UPPER_SNAKE_CASE`. Each `src/` area exposes an `index.ts`, and screens import from `src/store` and
  `src/ui`, not from deep paths.
- Never edit `app/.nsh/` (generated) or `app/target/`. The generated `app/.nsh/types/nsh/*.d.ts` is
  the most precise offline API reference.

## Theme tokens

- Colours come only from the tokens in [docs/design/tokens.md](docs/design/tokens.md), which live in
  `app/theme.json` (catppuccin dark = Mocha, catppuccin-latte light). Use token classes
  (`bg-background`, `text-muted-foreground`, `bg-working`, `text-err`, `border-sidebar-border`), or
  `token("name")` in TSX and `theme().color("name")` in Rust.
- Never hard-code hex colours, and never use `nsh.json` `"tailwind": { "colors" }`, because those
  cannot vary between light and dark.
- Show status as **glyph plus colour, never colour alone**, using the tables in tokens.md §6 (task,
  agent, file/git and connection status). One agent-status table serves every surface (working is
  `◐` in `info`, as on the board TUI), not candi's chrome colours.
- Use the type scale, spacing, sizing and radius from tokens.md §4 and §5 (`rounded-(--radius)`,
  JetBrains Mono for `font-mono`).
- If a widget's data is missing from the API, hide it or degrade it as
  [docs/design/screens.md](docs/design/screens.md) describes. Never fake the data.

## Bridge API rules (`bridge/`, `app/ext/`)

- `jg-bridge` contains no UI code. It is async (tokio) and returns typed values. It is its own cargo
  workspace (`[workspace]` in its Cargo.toml) and depends on `jonggrang-sdk` by path
  (`../../jonggrang2/crates/jonggrang-sdk`).
- Go through the bridge's types: `Bridge` for the device and pairing, `Connection` (`ConnState`, a
  reconnecting watch), `Remote` for snapshots, actions and `subscribe`. Do not call `jonggrang_sdk`
  directly from the app crate when the bridge already covers the call. Add to the bridge instead.
- Events are long-polled (`Remote::subscribe` / `events_wait`). When a batch has `reset: true`,
  re-fetch every snapshot. Ledger events carry only ids, so re-fetch `team_status` after task, agent
  or lease events.
- Respect the device mode: `read-only` hides every action, and `control` shows a pending state while
  the host confirms. A refused action is an error to show, not to retry.
- Across the TSX/Rust boundary (`app/ext/jonggrang-native`), pass structured data as JSON strings or
  serde types. An `async fn` returns a Promise; wrap blocking work in `blocking(…)`;
  `Result<T, String>` rejects the Promise on `Err`.
- Keep `nsh-core` / `nsh-base` in `app/ext/*/Cargo.toml` at the same version as the `nsh` CLI
  (0.12.0). Commit `app/nsh.lock` and each crate's `Cargo.lock`.
- Test bridge logic with `MockTransport` (canned replies) and the pure `Fsm`. No test may need a
  live host. Use `examples/probe.rs` for manual checks against a real host.

## API gaps: the jonggrang2 team owns the SDK and the operator API

- When the SDK or operator API lacks something the UI needs, add an entry to
  [`bridge/API_GAPS.txt`](bridge/API_GAPS.txt) (the gap, what the bridge does meanwhile, what would
  close it). Mark the widget ⛔ in screens.md if it applies, and tell the lead. The lead takes it to
  the jonggrang2 team.
- **Never edit `../jonggrang2`** (or any path outside this repo), not even for a one-line fix, and
  never vendor or patch the SDK here. Work around the gap in the bridge, or hide the feature.

## Test and gate commands

Run each command from its own directory.

| Area | Command | Notes |
|---|---|---|
| app (all) | `cd app && nsh check && nsh test` | type check + `cargo test` of `ext/` crates + headless TSX tests |
| app (one area) | `cd app && nsh check && nsh test src/<area>/<area>.test.tsx` | the usual per-task gate |
| bridge | `cd bridge && cargo test` | mock transport only |
| run the app | `cd app && nsh run` | headless machine: `GDK_BACKEND=x11 xvfb-run -a nsh run` |

- Write tests with `nsh/test`: `open("./App.tsx", { width, height, platform })`, then `shows`,
  `press`, `texts` and `waitFor`. The default viewport is a phone (390×844), so pass `width: 1200`
  to test the desktop layout. Cover phone and desktop widths for anything responsive.
- The first `nsh test`/`nsh check` builds for about 3 minutes and `app/target/` takes several GB.
  Agents share `app/target/` and wait on cargo's lock, so don't kill a build that looks stuck; it
  may be queued behind another agent's.
- Each task's own `accept` command is what `task_done` runs. Run it yourself first.

## Working in the team

- The `jonggrang` binary manages the workflow (tasks, leases, gate, messages, memory). Run
  `jonggrang skill` and follow it. Edit only the paths your task leases, and let `task_done` make the
  commit.
- Commit messages follow the Context / What / Why / Tradeoff / Caveats lines that `task_done`
  renders.
- Don't add markdown reports outside `docs/` or `app/`. Notes for other agents go in task notes or
  project memory.
