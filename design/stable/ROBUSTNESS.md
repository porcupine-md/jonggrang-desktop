# STABLE: reconnect, restart and long-run robustness

Task `stable-robustness`, 2027-01-01. Host: jonggrang 0.52.0 (candi 0.9.5), "This computer" (local
stdio). Throwaway projects (haiku lead plus worker-1, `up --ask`): run 1 `jgrob-270101-204158-6555`
(fixes, 3-min soak), run 2 `jgrob-270101-210941-18804` (every scenario again, sleep/wake and the
60-minute soak), run 3 (20-minute idle control, see Soak). Every run followed the real-host protocol: only
XDG_DATA_HOME was isolated, and `~/.config/jonggrang-desktop` was backed up, restored and
sha256-verified afterwards (2 files, identical each time).

Runs 2 and 3 ran a **frozen copy** of the app (`git archive aa473e9 app bridge` into
`~/.cache/jg-robust/src`, commit aa473e9 = this task's first commit plus stable-fix-2), so other
agents' edits in the checkout could not rebuild or reload the app mid-run.

## How it was measured

- **App diagnostics** (`app/src/store/diag.ts`, new). When the Storage key `jonggrang.diag` holds a
  period in seconds, the app prints one `[jg-diag] {json}` line per period to its log:
  - host calls per second and per method (`countingBackend` wraps the backend and is always on)
  - JS lag: max and p95 of a 50 ms timer's lateness
  - `perfStats().memory`
  - the connection state
  - the entry counts of every store and agent-model cache (`store.diagSizes()`)

  It also prints one line for each connection transition, each error toast and each background
  error. To turn it on, write `{"jonggrang.diag":"60"}` into `$XDG_DATA_HOME/dev.jonggrang.app/storage.json`
  before launch. nsh has no JS heap API, so the cache entry counts stand in for heap growth, and RSS
  comes from `/proc/<app>/status`. The app process is nsh's `nsh-app-…-linux-host` under `nsh run`
  (the parent of its `jonggrang mcp --operator` child).
- **Harness**: a copy of `scripts/e2e-real/run.sh` that writes the diag key and then runs
  `robust.py`. robust.py imports `e2e.py`'s `Run` to go through First run. After that it:
  - sends SIGKILL, then SIGTERM, to the app's operator child. SIGTERM stands in for a `jonggrang`
    upgrade, which ends the child the same way.
  - runs `jonggrang down`, then `jonggrang up` with the same team.
  - sends SIGSTOP to the app, waits 60 s, then sends SIGCONT.
  - runs the soak: every 120 s it prompts **both** worker-1 and the lead to run a 20 s printing python
    loop (a worker that left the team is restarted with `jonggrang agent restart`; none had to be),
    samples RSS every minute, and reads the diag ticks.

  Run 2 fixed two harness bugs. It now finds the app process as the `linux-host` under `nsh run`.
  First run also picked the wrong project: it kept its default, the most recently used running project,
  and busy real projects on the host outrank a new throwaway one. The harness now uses "Show all", filters
  by the throwaway project's name and clicks the one row left. The harness was kept in the session
  scratchpad, because `scripts/` was outside this task's lease.

## Results

| Scenario | Before | After |
|---|---|---|
| First open of a project | toast "connection closed: closed by this client" (stable-e2e) | **no toast**. Moving to the project's session reconnects (`connecting → online` at t=2 s); the cut-off calls now go to the quiet background status |
| Operator child killed (SIGKILL) | a background read in flight (transcript, prompt queue, listener) raised a "connection closed: [exited] …" error toast | **reconnected by itself in 1.2 s**, no toast, last data kept on screen (shot: board unchanged, "local socket" dot green). Run 2: 1.1 s, no toast |
| Operator child ended (SIGTERM, upgrade) | same as above | **reconnected in 1.2 s**, no toast. Run 2: 1.2 s, no toast |
| Team stopped and started while open | the old panes' scrollback and transcript caches stayed in memory until a disconnect (each restart gives every agent a new pane) | the project's agents follow the host, no toast, and the model now drops per-pane state for panes that are gone (see Fixes). Run 2: same, no toast |
| Sleep/wake (SIGSTOP 60 s) | not measured (run 1: the harness found no app process) | run 2: **PASS**. The app host process (`nsh-app-…-linux-host`) was stopped for 60 s, then continued. The connection **stayed online** (no `connecting` transition: the stdio child only buffered while the app was stopped), so no reconnect was needed and no banner or greying was shown. **No toasts**, no repeated ones, no background errors. At 3 s and 30 s after SIGCONT the board was current and no spinner was running (shots `12-wake-3s`, `13-wake-30s`). The nsh dev server logged `disconnected` / `connected, build 1` for its own host link, **without** a JS reload (no new diag `start` line, so the state was kept). The 60 s diag tick that fell inside the stop was skipped rather than fired late, and the next ticks showed lag max 14 ms, p95 0 ms |
| Soak, 60 min, busy team | not measured (run 1: 3 min only) | run 2: **PASS with one finding**. 30 prompt rounds to both agents, which stayed `working`, and no worker restarts. **Every JS cache count stayed flat**. Calls/s were flat: mean 1.06, first 10 min 1.11, last 10 min 1.05. JS lag stayed low: max 56 ms, p95 ≤ 2 ms, with no trend. The app log had **no toasts, no background errors, no console errors and no unhandled rejections** during the soak. **App RSS grew linearly by about 0.38 MB/min**, from 353 to 373 MB (+18 MB between the first and last 10-minute means, about +5 %/h). The idle control (run 3) and a headless repro point to nsh's native host, not the app's JS (see Soak) |
| Console warnings in normal use | `a signal was written in an effect (Shell.tsx:229)` on every launch | gone: nav reads the layout test directly (`nav.setReplaces(single)`) |

After a team restart, the app's sidebar matched the host's `team_status` at every check. An idle
worker with no task leaves the team (`gone`), and the app hides it, as it should.

## Soak (run 2) and idle control (run 3)

Samples were taken once a minute. RSS is the `linux-host` process's VmRSS; the diag ticks come from the app
log. The diag clock starts at launch, and the soak started at t≈370 s.

| | busy, 60 min (run 2) | idle, 20 min (run 3) |
|---|---|---|
| prompts | both agents every 120 s (a 20 s printing loop each) | none: the team sat idle after First run |
| app RSS, first → last | 360 988 → 381 664 kB | 338 044 → 336 660 kB |
| first-10-min mean → last-10-min mean | 361.5 → 380.1 MB (+18.2 MB) | 338.2 → 337.2 MB (−1.0 MB) |
| least-squares slope | **+380 kB/min** | −99 kB/min (flat) |
| operator child RSS | 38.3 → 39.2 MB | 37.6 → 37.4 MB |
| calls/s mean (min–max) | 1.06 (0.45–1.67) | 0.34 (max 3.37 at First run) |
| JS lag max / p95 max | 56 ms / 2 ms | 76 ms (at First run) / 1 ms |
| toasts, errors, rejections | none | none |

RSS in MB, one sample per minute (run 2):
`352 351 355 356 350 352 352 352 352 353 353 354 354 355 355 356 356 357 357 357 357 358 358 359 359
360 360 361 361 361 362 363 363 363 364 364 364 365 365 366 366 366 366 367 367 368 368 369 369 369 369
370 370 370 370 371 371 372 372 372`

The entry counts stayed constant for the whole hour:

| count | value |
|---|---|
| `store.recent` | 200 (its cap) |
| `store.panes` | 76 |
| `store.projectTeams` | 13 |
| `store.listeners` | 3 |
| `model.rawOutput`, `model.lastOutput`, `model.answeredBox` | 2 each |
| `model.prevViews` | 3 |
| `model.quietTimers` | 0–2 (set and cleared each round) |
| transcripts, scrollback, paneText, needsInput, firstSeen, questionSeen | 0 |

**Where the growth is.** It follows event traffic, not time: the idle control stayed flat, and no
JS cache grew. `/proc/<pid>/smaps` showed the growth split between `[heap]` and anonymous mappings:
+1.0 MB `[heap]` and +2.8 MB anon over 8.5 minutes. Those mappings hold both glibc malloc (QuickJS,
GTK) and its per-thread arenas (the host runs 80 threads), so smaps cannot tell JS from native.

A headless repro ran the app's JS and reconciler with no GTK. It used a scratch `nsh test` over the
shell entry, removed afterwards. The mock pumped about 100k `agent_status` and `pane.output` events
into two agent panes in 90 s, and the test process grew about 27 MB. That is roughly 0.3 KB per event.
The real hour had at most a few thousand events (about 55 `events_wait` returns a minute) and grew
18 MB. So the app's JS side explains at most a small part, and most of the growth is in the native
host's update path (GTK text and layout as sidebar and board labels change) or in allocator
fragmentation under it.

No app-side leak was found to fix. heaptrack and valgrind are not installed on this host, so
the native side could not be profiled. At this rate the growth is about 25 MB an hour, or about
200 MB over an 8-hour busy day, if it never levels off. That is a follow-up (see Open), not a
blocker.

## Fixes

1. **No toast for a connection the app closed, and none for lost connections from background work**
   (`store.ts`). `fail(e, user)` now treats two kinds of error differently:
   - `isSelfClosed` ("closed by this client") never toasts.
   - `isConnectionLost` covers the SDK's Closed, Unreachable, HostStopped and ModeChanged errors,
     plus the native "offline: …", "not online (…)" and "not connected". From background work
     (`host.fail` in the agent model, event listeners) it goes to `backgroundError`, and the
     reconnect banner covers it.

   An action the user started (`act`) still toasts when the connection drops under it, because
   that action did fail.
2. **Per-pane caches pruned** (`agentModel.ts`). `checkAll`, run after every snapshot, drops what
   the model keeps for panes that are no longer in `panes()`:
   - the maps: `rawOutput`, `transcripts` (a whole scrollback each), `answeredBox` and
     `quietTimers` (cleared)
   - the signals: `lastOutput`, `scrollback` and `needsInput`
3. **Shell effect wrote a signal** (`Shell.tsx`, `nav.ts`): replaced with a function that nav reads
   at each Back/Forward.
4. **Diagnostics** (`diag.ts`, `store.diagSizes()`): described above. They are off by default.

## Open

- **Native RSS growth under a busy team** (about 0.38 MB/min, event-driven; see Soak). Next steps:
  - a 4-hour soak, to see whether it levels off
  - a heap profile of the `linux-host` (heaptrack), to name the allocator
  - the same soak on macOS (AppKit host), to tell nsh's GTK path apart from the app

  If it is nsh's, report it upstream with the headless repro above.
- The harness belongs in `scripts/e2e-real/` as a `--robust` mode, with the frozen app copy and the
  First-run filter pick described above. That needs a task that leases `scripts/` (proposed to the
  lead).
- At launch, before First run picks a project, the app reads the default "This computer" session.
  Here that was a dead session, `perfw1x7`, and the app retried its `events_history` every 2 s
  ("candi is not running"). Those errors go only to the quiet background status and stop once a
  project is open. This is harmless, but it is wasted calls on the first screen.
