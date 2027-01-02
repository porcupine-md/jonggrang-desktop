# NSH toolchain notes (for the native Jonggrang client)

What the `nsh-scaffold` spike found. NSH v0.12.0 (`nsh 0.12.0 (7b4d3a7)`), Linux x86_64, GTK 4.22.
Docs: <https://nsh.dev/docs>. The generated declarations in `app/.nsh/types/nsh/*.d.ts` are the most
precise API reference you have offline: every prop and test step has a doc comment there.

## Install

```sh
curl -fsSL https://nsh.dev/install.sh | sh   # GitHub release tarball, sha256-checked
nsh --version                                # nsh 0.12.0 (7b4d3a7)
```

- Installs to `~/.nsh` (override with `NSH_INSTALL_DIR`), symlinks `~/.local/bin/nsh`. Pin with
  `NSH_VERSION=v0.12.0`. `nsh upgrade` updates in place.
- Prefer the installer over `cargo install nsh-cli`: the crate is the CLI only, without the runtimes.
- Linux needs glibc 2.39 and GTK 4.14+; building Rust needs `libgtk-4-dev clang`.
- `nsh check` downloads TypeScript 7 (native tsc) from npm once; no Node needed.

## Commands (run inside `app/`)

| Command | What it does |
|---|---|
| `nsh init app --template mixed --name Jonggrang` | How `app/` was made. Templates: `ts`, `rust`, `mixed`. No `--id` flag: set `"id"` in `nsh.json` by hand. |
| `nsh test` | `cargo test` of the app's crates, then builds a **headless runner** with them linked in, then runs `*.test.ts(x)` importing `nsh/test`. No window needed. This is the task gate. |
| `nsh check` | `cargo check` of the crates, then a TS type check. |
| `nsh build` | Bundles TSX to QuickJS bytecode into `.nsh/out`. Prints class/theme warnings. |
| `nsh run` | Builds a dev host (GTK on Linux) with the crate linked in, opens a window, hot-reloads TSX; Rust edits rebuild and restart. `--target ios|android|web|tui|gpui|macos|windows`. |
| `nsh package --target linux` | An installable package from the prebuilt runtime. |
| `nsh add --path ext/<crate>` | Register another Rust crate (nshm). `nsh add <crate>` for crates.io / `github:` ones. |

Timings on this machine (cold): crate build ~1m20s, headless runner ~2m, so the **first `nsh test` takes
~3 min**; warm runs take <1 s. `nsh check` builds again (~3 min cold). `app/target/` grows to ~4.5 GB.
The dev host for `nsh run` is a separate build (~1m45s cold).
Headless machine: `nsh run` builds the host, then exits 1 with `Gtk-WARNING: Failed to open display`.
To actually launch it there: `GDK_BACKEND=x11 xvfb-run -a nsh run` (prints
`• Linux (<host>) connected, build 1` once the window is up). Verified on this machine.
`-v` shows cargo output and warnings (`nsh check` summarizes them as "1 warning: -v shows it").

## Project layout (`app/`)

```
App.tsx              entry: mount(() => <Window id="main">{App}</Window>)
App.test.tsx         tests (nsh test)
nsh.json             name, id (dev.jonggrang.app), version, build, theme, appearance, dependencies
theme.json           design tokens (shadcn cssVars, light + dark)
nsh.lock             resolved nshm versions: commit it
tsconfig.json        extends ./.nsh/tsconfig.json
assets/fonts/        JetBrains Mono (OFL, licence in OFL.txt)
ext/jonggrang-native/  the app's Rust crate (an "nshm"): Cargo.toml, Cargo.lock, src/lib.rs
src/                 (create as App.tsx grows) TSX modules
.nsh/                generated: types, runner sources, build output. Ignored. Never edit.
target/              cargo output. Ignored.
```

The crate's `Cargo.toml` has its own `[workspace]` and depends on `nsh-core = "0.12.0"` and
`nsh-base = "0.12.0"`; keep those at the same version as the `nsh` CLI when upgrading.
(`nsh-base` is currently unused → a cargo "unused dependency" warning; it gives Rust components
`theme()`. Keep it for when components move to Rust.)

## Mixed template: Rust ⇄ TSX

`ext/jonggrang-native/src/lib.rs`:

```rust
use nsh_core::prelude::*;

#[native_module("jonggrang-native")]       // the specifier TSX imports
fn native(registry: &mut Registry) {
    registry.module::<Core>();              // also .register::<Component>(), .class::<Class>()
}

/// Doc comments become the TS docs.
#[module] pub struct Core;
#[module] impl Core {
    pub fn version() -> String { … }                  // sync: runs inside the TSX call
    pub async fn hello(name: String) -> String { … }  // async: Promise<string> in TSX
}
```

```tsx
import { Core } from "jonggrang-native";
Core.version();                 // string
await Core.hello("jonggrang");  // "hello, jonggrang"
```

- Declarations are generated into `.nsh/types/jonggrang-native.d.ts` on the first build
  (`nsh test` / `check` / `run`). Until then, TS sees no such module.
- Three export kinds: **module** (`#[module]` struct + impl: static functions), **class**
  (`#[class]` struct + impl: `new Counter()`, methods, `#[getter]` for properties), **component**
  (`#[derive(Props)]` props struct + `#[derive(Event)]` enum + `#[component] fn` returning
  `impl IntoElement`; events surface as `onPress` etc. via `cx.emit(...)`). The scaffold's original
  `Badge`/`Format`/`Counter` demo is in `nsh init --template mixed` output if you need a reference.
- `async fn` runs as a task on NSH's services, off the UI thread. For blocking or CPU-heavy work
  wrap it in `blocking(move || …)`. `Result<T, String>` → a rejected Promise on `Err`.
- A module fn taking `cx: &mut ModuleCx` reaches the platform in order with the UI (returns a Promise).
- Pass structured data as JSON strings or serde types; the docs' disktree example uses
  `async fn request(route: String, body: String) -> Result<String, String>`.
- Rust → TSX push events: no general event bus documented. Options: components emit events
  (`cx.emit`), or a module exposes `Module.on("event", handler)` (the nsh-extra convention), or TSX
  polls/awaits an async fn (long-poll). Verify before building the jonggrang event stream on it.
- `cargo test` in the crate runs as part of `nsh test` (`#[cfg(test)]` tests in lib.rs).

## Styling / theme

- `nsh.json` `"theme": "theme.json"` → shadcn `cssVars` with sections `theme` (shared: fonts),
  `light`, `dark`. Every name in `light`/`dark` becomes a token with both appearances and a Tailwind
  color: `bg-working`, `text-err`, `bg-crust/30` all work. `token("working")` reads it in TSX,
  `theme().color("working")` in Rust. Generated list: `.nsh/types/nsh/tokens.d.ts`.
- Our `theme.json` = candi `catppuccin` (dark, Mocha) / `catppuccin-latte` (light). Extra tokens:
  candi roles `crust mantle base surface0 surface1 ok info warn err review`, and status
  `working (info/blue) blocked (err/red) done (ok/green) idle (overlay0) waiting (warn/amber)`.
- `nsh.json` `"tailwind": { "colors": … }` also adds colors but **cannot vary by appearance**: use
  theme tokens for anything that must differ in dark mode.
- `"appearance": "system"` (default) follows the OS; `setColorScheme("dark")` overrides at runtime;
  `dark:` classes work; `colorScheme()` is reactive.
- Responsive: `sm 640 / md 768 / lg 1024 / xl 1280 / 2xl 1536` points of **window** width (not device).
  `hidden md:flex` and `flex md:hidden` work (verified by tests at 390 vs 1200 wide). `max-md:`,
  `min-[600px]:`, `portrait:`, `ios:`/`android:` variants and `@container` queries exist.
  Reactive window size in code: `windowSize()` from `nsh`.
- Fonts: `import "./assets/fonts/X.ttf"` registers the family. **An import whose value is unused is
  elided by TS and the font is dropped**: for fonts named only in the theme, import for side effects
  (`import "./assets/fonts/JetBrainsMono-Regular.ttf";`), one file per weight. `font-sans`/`font-mono`
  are set in `cssVars.theme`.
- Lengths are points; percentages are strings. Default flex direction is **column**, `flexShrink: 0`.
- Text must be inside `<Text>`; a bare string in a `<View>` is a build error. Default text is black
  14pt: always give a `text-*` color class.
- Unknown classes are a build **warning** (`unknown class 'bg-…'`), not an error: read `nsh build`
  output after adding classes.

## Components used so far

- `Tabs`/`Tab` (`nsh/base`): headless. The app owns selection: `selected={sig() === id}` +
  `onPress={() => sig.set(id)}`; no `onValueChange`. `indicatorClass="bottom-0 h-0.5 bg-primary"`
  gives an animated underline. Style children with `group` on the Tab and `group-selected:` on text.
  `orientation="vertical"` only changes arrow keys; layout is `flex-col` in `class`.
- No `Sidebar` component: a sidebar is a `View` (or `ResizablePanelGroup`/`SplitView` for resizable).
- `TabBar` (`nsh/mobile`) is the native iOS/Android tab bar and renders **nothing on desktop/web**.
  The shell uses a hand-rolled bottom `Tabs` row below `md:` so it shows everywhere; switch to
  `TabBar` on phones later if the native look is wanted (`ios:`/`android:` variants or `platform`).
- `Window` (`nsh/desktop`) wraps the root; `titleBar={{ style: "hidden" }}` + `TitleBar` for a custom
  title bar. `If`/`Each` are globals (no import); `Each` children get accessors (`s().id`).
- Reactivity: `signal(v)` → call to read, `.set()` to write (Solid-like).

## Testing (`nsh/test`)

```tsx
const app = await open("./App.tsx", { width: 1200, height: 800, platform: "linux" });
app.shows("id:sidebar");            // testID selector; also text:, label:, role:button[Save]
await app.press("id:side-machines");
app.texts("id:content");            // texts under a view
await app.waitFor("text:hello, jonggrang");   // for async results
```

- Default viewport is a phone (390×844); pass `width`/`height` to test the desktop layout.
- Each `open` is a fresh app on its own engine. Options: `storage`, `network` (route map: requests
  fail unless listed), `colorScheme`, `platform`, `locale`, manual `clock`.
- `nsh test --filter <name>`, `--trace`, `--junit <file>`, `--coverage`.

## Gotchas

- First build is slow (minutes) and big (GB in `target/`); agents running `nsh test` concurrently in
  the same `app/` share `target/` and will serialize on cargo's lock.
- `nsh init` writes a `README.md` in `app/` (kept: it documents the template).
- `id` defaults to `com.example.<name>`; changed to `dev.jonggrang.app`.
- Without a `"capabilities"` key the app may use the network freely; once it exists, everything not
  listed is denied (relevant when the client talks to jonggrang daemons).
