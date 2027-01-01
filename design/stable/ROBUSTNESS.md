# STABLE: reconnect, restart and long-run robustness

Task `stable-robustness`, 2027-01-01. Host: jonggrang 0.52.0 (candi 0.9.5), "This computer" (local
stdio). Throwaway project `jgrob-270101-204158-6555` (haiku lead plus worker-1, `up --ask`). The run
followed the real-host protocol: only XDG_DATA_HOME was isolated, and `~/.config/jonggrang-desktop`
was backed up, restored and sha256-verified afterwards (2 files, identical).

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
  comes from `/proc/<app>/status`. The app process is the parent of its
  `jonggrang mcp --operator` child.
- **Harness**: a copy of `scripts/e2e-real/run.sh` that writes the diag key and then runs
  `robust.py`. robust.py imports `e2e.py`'s `Run` to go through First run. After that it:
  - sends SIGKILL, then SIGTERM, to the app's operator child. SIGTERM stands in for a `jonggrang`
    upgrade, which ends the child the same way.
  - runs `jonggrang down`, then `jonggrang up` with the same team.
  - sends SIGSTOP to the app, waits 60 s, then sends SIGCONT.
  - runs the soak: every 150 s it prompts worker-1 (or the lead when worker-1 is gone) to run a 20 s
    printing python loop, samples RSS every minute, and reads the diag ticks.

  The harness was kept in the session scratchpad: `scripts/` was outside this task's lease.

## Results

| Scenario | Before | After |
|---|---|---|
| First open of a project | toast "connection closed: closed by this client" (stable-e2e) | **no toast**. Moving to the project's session reconnects (`connecting → online` at t=2 s); the cut-off calls now go to the quiet background status |
| Operator child killed (SIGKILL) | a background read in flight (transcript, prompt queue, listener) raised a "connection closed: [exited] …" error toast | **reconnected by itself in 1.2 s**, no toast, last data kept on screen (shot: board unchanged, "local socket" dot green) |
| Operator child ended (SIGTERM, upgrade) | same as above | **reconnected in 1.2 s**, no toast |
| Team stopped and started while open | the old panes' scrollback and transcript caches stayed in memory until a disconnect (each restart gives every agent a new pane) | the project's agents follow the host, no toast, and the model now drops per-pane state for panes that are gone (see Fixes) |
| Sleep/wake (SIGSTOP 60 s) | not measured | **not measured yet**: the first run could not find the app process (the harness looked for it wrongly, now fixed). Open |
| Soak | not measured | **3 min only** (validation run): 0.79 calls/s mean (1.03 max), JS lag max 4 ms (p95 0 ms), no toasts, no errors in the app log. **The 60-minute soak is still open** |
| Console warnings in normal use | `a signal was written in an effect (Shell.tsx:229)` on every launch | gone: nav reads the layout test directly (`nav.setReplaces(single)`) |

After a team restart, the app's sidebar matched the host's `team_status` at every check. An idle
worker with no task leaves the team (`gone`), and the app hides it, as it should.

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

- The 60-minute soak with a busy team (RSS trend, calls/s, lag) and the SIGSTOP/SIGCONT wake still
  need a real-host run with the harness above. Don't edit `app/` during that run: the nsh dev server
  rebuilds on every change and shows "Update ready · Reload".
- The harness belongs in `scripts/e2e-real/` as a `--robust` mode. That needs a task that leases
  `scripts/`.
