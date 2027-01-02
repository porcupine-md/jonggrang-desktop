# v6 performance profile: why the app feels slow

**Setup (2027-01-01, worker-1).** I ran a HEAD snapshot of the app, built outside the checkout, with throwaway
instrumentation:

- Every `Backend` call was logged with its start time, its duration and the number of calls in flight.
- A 50 ms timer measured how late the JS thread ran (lag).
- Counters tracked how often `agentModel` `views`/`items` recompute.
- `store.apply` was timed.

The host was the local jonggrang 0.51.0 over stdio, with 80 panes in all sessions on the machine. The app ran on Xvfb
at 1440×900. I used a throwaway project `perfw1x7` with a claude:haiku lead and worker in `--ask` mode. The lead added
about 100 tasks with `task_add` while the worker ran them, so the board changed every few seconds. Clicks were sent
with xdotool. "Response" means the first change to the window's pixels, polled every 60 ms, so read it as ±60 ms. No
repo code was changed. Teardown: session stopped, project forgotten, snapshot deleted.

## 1. Numbers

### Click → first visible response

| Action | Light load | 81–99 tasks, 2 busy agents |
|---|---|---|
| Open app (first run → board) | 188 ms first paint, board filled ≈1.6 s | — |
| Open an agent (sidebar row) | 165–190 ms | 190 ms |
| Go to Board | 186 ms | 271 ms |
| Send the goal (Board composer) | 172 ms ("Sent to the lead" at 435 ms). `agent_prompt` itself took 316 ms | — |
| Approve a prompt (card button) | 125 ms card gone. `pane_keys` took **282–335 ms**, queued behind `pane_read` | — |
| Toggle Kanban → List / List → Kanban | — | **537 / 428 ms** |
| Open the palette (Ctrl+K) | — | **0.5–1.0 s**, then the **JS thread freezes 3–8 s at a time while it is open** (below) |
| Open a task drawer | — | the click landed on another card, because Queued re-sorted under the pointer (F5); a 5.2 s freeze followed |

Switch project: not measured. The only other projects were real user teams, and switching the machine's session is
off limits in real-host tests.

### Palette freeze (the biggest single finding)
I opened Ctrl+K on the 90-task board, waited, then pressed Escape at +22.4 s. JS lag per 50 ms tick (ms after opening →
lag):

```
+0.8 s 554   +4.0 s 3137   +4.6 s 565   +5.2 s 552   +11.9 s 6634   +12.5 s 546   +20.4 s 7806   +27.8 s 7401 (after Esc)
```

With the palette closed, lag never went above 160 ms in the whole run: 8 ticks over 300 ms in 10 minutes, all of them
while the palette was open or just after it. Escape itself was handled about 5 s late.

### Host event → app
- **`events_wait` returns every ≈575 ms** on stdio, even for a batch of one event (70 polls in 43 s: p50 577 ms, p90
  681 ms). Any host event (agent status, task claimed/done, needs_input) therefore reaches the app **0–600 ms late
  (≈300 ms on average)** before the app does any work. The app then applies the batch in ≤1 ms (`PERF apply` showed
  deliver 0–1 ms, apply 0–1 ms). Most batches are `pane_change:output` of the board TUI pane and the agent panes.
- A task claimed/done moves its Board card on the next `team_status`, 250 ms debounce plus 4–55 ms for the call:
  **≈0.3–0.9 s after the host event in total**.
- A permission prompt reaches the sidebar with the agent_state event (same 0–600 ms). The card's text comes from a
  screen parse after 1.2 s of quiet output (`quietMs`), and the first text shown was "Claude needs your permission"
  (F6).

### Operator calls (app request log)

| Phase | Calls/s | Breakdown |
|---|---|---|
| First-run screen (connect + project list, 14 running projects) | 1.8 | `teamStatusOf` ×14 p50 471 ms (max 4.9 s); `panes` 5.4 s; `taskLedger`/`reviewList`/`agentFeatures`/`pendingConfirms`/`hostInfo` all ≈4.85 s: **queued behind the sweep** |
| Open app → board, first 6 s | 7.5 | `teamStatusOf` ×14 again (2.3/s), snapshot calls 40–260 ms |
| Board, lead working | 2.2 | `nextEvents` 1.6/s; `paneRead` 0.33/s (**the hidden board-TUI pane `w1:p2`: 8 of 14**) |
| Lead Conversation open | **5.8** | **`paneRead` 4.1/s of the lead pane, 400 lines** (p50 49 ms, p90 238 ms, max 957 ms), even though 0.50+ transcripts come from `agent_transcript`; `nextEvents` 1.5/s |

Cost of each call on the host itself (measured alone with a JSON-RPC bench; the stdio server answers one at a time):
`team_status` 2 ms, `agent_transcript` 2 ms, `review_list` 2 ms, `events_history` 28 ms, `pane_read` 15 ms (400 lines or
screen), `workspace_list`/`tab_list` 15 ms, **`pane_list {all_sessions}` 160 ms and 74 KB** (80 panes on this machine).
Six `pane_read`s sent together finish at 16/31/46/62/77/93 ms: fully serial. A `team_status` sent behind a pending
`events_wait` on the same child waits until it ends (1030 ms; gap 28). The bridge avoids this by putting `events_wait`
on a second child.

### App-side compute
- `agentModel.views` recomputes **≈9×/s** while agents work (1192 → 1237 in 5 s). Each run costs ≈0.2 ms, so the
  compute is cheap; the cost is in what it sets off. Every recompute rebuilds every `AgentView` object, and each
  dependent (sidebar rows, Inbox, board header, palette) renders again.
- JS lag with the palette closed: ≤160 ms. The worst was at startup (157 ms).
- Startup: the dev host was already built, and the first backend call came 2.5 s after `nsh run` started. With a saved
  project, the connect screen showed "Reopening perfw1x7" and then failed ("This computer did not list its projects in
  time"). On a cold first run, the board was usable ≈1.6 s after Open app. Before that, the first-run screen waited
  about 5 s for the project sweep (above).

## 2. Causes ranked by impact, with a fix for each

### C1. The palette rebuilds every entry on every store change (multi-second freezes). Fix now, S
`screens/overlays/GoToAnything.tsx`: `all = () => paletteEntries(props)` and `shown = () => visibleEntries(...)` are
plain functions that `items={shown()}` reads. Each store change (views 9×/s, `task.added`, `team_status`) rebuilds
every command, agent and task entry, matches them again, and renders the whole list again in `V3Palette`.
**Fix:**
- Make `all` a `computed`. Build it once when the palette opens (`untracked` snapshot) and refresh it at most every 1 s.
- Make `shown` a `computed` of `all` + `query`, and cap the rows it renders (e.g. 50, with "N more").
- Key the `Each` rows by entry id, so a new task adds one row instead of rebuilding the list.

**Expected:** the 3–8 s freezes go away. Opening takes <100 ms.

**Done (perf-palette):** `all` is a `computed` over an `untracked` snapshot that a 1 s tick refreshes; `shown` is a
`computed` capped at `MAX_ROWS` (50) plus a disabled "N more" row. Both use `sameRows` as `equals`, so a refresh
that changes nothing keeps the list. `V3Palette` memoises `items`/`byId`, and nsh `Command` keys its virtualized rows
by id.

**Measured (headless, perf-palette):** `palette.perf.test.tsx` opens `palette.perf.entry.tsx` in the `nsh test`
runner: `<Overlays>` over a `MockBackend` board of 90 tasks and 9 agents. Every 100 ms the mock adds a task or flips an
agent's status, each a host event the store applies. A 50 ms timer measures JS lag while the palette stays open for 20 s
at 1440×900. The test asserts the target (max lag <150 ms, open <100 ms).

| | max lag open | ticks >150 ms / ticks | open (press → next tick) | churn events applied |
|---|---|---|---|---|
| parent (`f6b145b^`) | **1302 ms** | 21 / 21 | 473 ms | 42 (the churn timer starved) |
| this change | **22–24 ms** | 0 / 416 | 54–55 ms | 229 (board grew 90 → 204 tasks) |

With the palette closed, lag stayed ≤2 ms in both. **What this proves:** the palette's own work was what froze the
thread. The freeze reproduces without the real host, the shell, the sidebar or the Conversation, and the change removes
it, including the matcher and the native `Command` list under a 200-task board. **What it doesn't prove:** the headless
runner does no GPU paint and has no real stdio latency, and the rest of the app (sidebar, board, Inbox) isn't mounted.
So the real-host numbers can be higher, and C6's re-renders outside the palette aren't covered. A real-host run
(§Setup) is still worth doing once C6 lands.

### C2. Every host event waits up to 600 ms in `events_wait`. Needs 0.52 (push), part fixable now
The stdio `events_wait` answers about every 575 ms however early the event came. **Now:** nothing the app can do on
the host. Make sure no UI reaction adds more waiting on top:
- The `team_status` debounce is 250 ms. Apply `data.delta` where it is present (it already does) and drop the debounce
  to 50 ms.
- Don't wait `quietMs` 1.2 s before the first screen parse of a new needs_input (parse at once, then again when quiet).

**0.52:** the operator push events (`capabilities.experimental."jonggrang/events"`) or concurrent stdio requests remove
the poll cadence. **Expected:** event → UI goes from ≈0.3–0.9 s to <100 ms.

### C3. The Conversation polls 400 lines of the pane at 4 Hz on a serial server. Fix now, M
While an agent's Conversation is open, the store reads its pane at 4 Hz (`store.ts` `paneTickMs: 250`,
`paneLines: 400`). That is 245 reads a minute, and it is the reason `pane_keys` (the user's Allow click) waited
282–335 ms and `pane_read` reached p90 238 ms.
**Fix:**
- When `features.transcript` is on, the Conversation is built from `agent_transcript`. Only the needs-input detector
  needs the screen, and it reads it itself (`checkPane`). So don't `watchPane` the agent pane in Conversation
  (`agentModel.ts` ~1484 already does this only as a fallback; find the caller that still registers the pane as
  visible: `panes/controller.ts:76 setVisiblePanes` from the hidden LivePane).
- Otherwise drop to 1 Hz with `pane_read {offset}` deltas.

**Expected:** about 4 fewer calls/s, and user actions no longer queue. An Allow or Send answers in ≈20 ms instead of
≈300 ms.

**Done (perf-agent-model):** the 4 Hz reader was the pane controller: every controller (the desktop screen's own one in
`panes/index.tsx` DesktopPane and the Conversation's in `AgentPanel`) called `feed.show` on mount. Now the feed runs only
while a view that draws the pane is attached (`c.attach()` in `AgentView`/`LivePane`); marking the pane visible still
happens but reads nothing. A scrollback transcript (no `agent_transcript`, or pi/opencode) is read by the model itself
once per tick (1 Hz): 400 lines once, then the last 100 lines merged by `mergeScrollback` (a full read when they don't
overlap). `workspace.test.tsx` checks the Conversation tab opens no stream. The Rail re-ran its task effect (a `diff`
call) on every change of the agent's view, 5×/s while the agent worked; it is now keyed on a `computed` of the task id and
status, so it fetches once per task or status change.

**Measured (headless, perf-agent-model):** `panes/conversation.perf.test.tsx` opens `conversation.perf.entry.tsx`: the
production store and agent-model timings over a `MockBackend` (`v50()` or `v4()` as a 0.49 host) whose calls are served
**one at a time, 15 ms each**, like the stdio host, with `events_wait` answering no sooner than 575 ms. worker-3 is busy
(its pane prints every 200 ms; on 0.50 its transcript grows every 2 s), the board TUI pane prints every 200 ms, and no
other agent has a prompt. Calls are counted over 10 s with the board alone, then 10 s with worker-3's Conversation open,
then 6 s with a permission box up before Allow once is pressed. "click wait" is how long a click at a random moment of the
window would wait for the host line (sampled every ms from the calls' service times).

| Conversation open, 10 s | calls/s without / with `nextEvents` | agent pane: reads / live streams | `diff`/s | host busy | click wait p99 |
|---|---|---|---|---|---|
| 0.50, parent (`f4b1770^`) | 5.6 / 7.4 | 0 / **2** | 5.0 | 8.9 % | 15 ms |
| 0.50, this change | **0.49** / 2.27 (board alone 0.20 / 1.88) | **0 / 0** | 0 | 0.7 % | 0 ms |
| 0.49, parent | 8.5 / 10.2 | **4.0/s** (400 lines) / 2 | 4.4 | 20 % | 35 ms (max 56) |
| 0.49, this change | **0.98** / 2.75 (board alone 0 / 1.78) | 1.0/s (400 once, then 100) / 0 | 0 | 1.5 % | 5 ms |

With the prompt up, the 0.50 line does 1.1 calls/s (the quiet re-check reads the screen ≈every 4 s, plus the
`needs_input` reads at once and when quiet, and one snapshot); the 0.49 line 2.1/s (its 1 Hz scrollback read goes on).
**Allow once:** 0 calls queued ahead of `pane_keys`, 15 ms of host time (its own call), in both hosts, before and after;
press → `pane_keys` answered 21–22 ms. The test asserts the targets: on 0.50 no read or stream of the agent pane,
<1.5 calls/s without `nextEvents` and <1 call/s over the board alone; on 0.49 ≤1 read/s, <1.5 calls/s; on both
`pane_keys` with ≤1 call ahead and <50 ms, and a p99 click wait +15 ms <50 ms. **`nextEvents` is excluded** from the
1.5/s: it is the host's `events_wait` cadence (≈1.8/s with or without a Conversation, C2), and the bridge runs it off the
serial line. **What it doesn't prove:** the mock serves every call in 15 ms, so it doesn't reproduce the real host's slow
`pane_read`s (p90 238 ms) that made `pane_keys` wait 282–335 ms; the Allow gain shows here only as the host's load (20 %
→ 1.5 %) and the click wait. A real-host run is still worth doing.

**C2 (done in perf-store):** `teamDebounceMs` is 50 ms (was 250); ledger events with `data.delta` were already
patched without a re-fetch, so only delta-less events (and `agent_status`) wait for it. A board move is now the
`events_wait` cadence plus ≈50 ms plus the call.

**Measured (headless, perf-store):** `app/src/store/store.perf.test.tsx` runs the production store timings over a
`MockBackend` whose calls are served **one at a time** with the profile's host costs (`team_status {project}` 470 ms,
`pane_list` 160 ms, `team_status`/`review_list` 2 ms, `pane_read`/`workspace_list`/`tab_list` 15 ms, `events_history`
28 ms), 14 running projects, and `events_wait` answering on a 575 ms grid off the serial line (the bridge's second
child). A delta-less `task.claimed` is emitted at a random phase of the grid, 16 times, after the project sweep is over;
the time runs until `store.tasks()` shows the task running.

| event → board move (ms) | total p50 / p90 / max | `events_wait` part (host) p50 / p90 | app part (delivery → move) p50 / p90 |
|---|---|---|---|
| parent (`f16fb3d^`, 250 ms debounce) | 513 / 758 / 769 | 258 / 503 | **255 / 256** |
| this change (50 ms debounce) | 274–417 / 595–624 / 628 | 218–361 / 539–568 | **55 / 56–60** |

The app's part went from ≈255 ms to ≈55 ms (50 ms debounce + the 2 ms `team_status`). The rest is where in the 575 ms
cadence the event lands: 0–575 ms, ≈290 ms on average. So **<0.4 s holds at p50 but not at p90 on 0.51** (p90 ≈0.6 s);
only 0.52's push (or concurrent stdio) can remove the cadence. The test asserts the app part p90 <150 ms and every move
<575 + 150 ms.

**C2 (done here):** an `agent_state` needs_input event, or an `agent_status` of blocked/needs-you, reads the screen at
once and again once output is quiet.

### C4. `pane_list {all_sessions}` (160 ms, 74 KB) runs again on every pane/process event. Fix now, S
`store.ts apply()`: every `pane` event and every `pane_change` with `what: process` sets `pn`, which calls
`refreshPanes()`. On this machine that is a 160 ms call, serialized ahead of everything else, and it returns every
pane of every session (80).
**Fix:**
- Debounce `refreshPanes` (500 ms, trailing).
- Patch the one pane the event names where possible (`process` carries the pane id).
- Ask only for the open project's session plus the sessions of agent panes, or `all_sessions` only when the Machine
  view is open.

**Expected:** −160 ms of serial host time per pane event. The big JSON parse leaves the JS thread too.

**Done (perf-store):** `pane` and delta-less `pane_change` events call `schedulePanes()`: one trailing `pane_list`
`paneRefreshMs` (500 ms) after the last of a burst. `pane.process` carries `state`/`pid`/`name`/`cmdline` (operator
`operator_events.rs`), so it patches `Pane.process` in place (exited → `null`) and reads nothing, unless the pane is
unknown to the store. `pane.closed` drops the pane at once; the debounced read confirms it. **Not done:** scoping the
list. The bridge always sends `all_sessions: true` on a 0.51 host (`Remote::panes`), and `backend.panes` takes only a
workspace; a per-session list needs a bridge argument first. With the debounce and the patch it runs far less often.

### C5. The first run and project open sweep every project's team (14×) and block the snapshot. Fix now, S
`refreshProjectTeams(true)` runs inside `refreshAll`, once on connect and again on open. Its 14 `teamStatusOf` calls
(p50 471 ms on busy projects) run before `taskLedger`, `reviewList`, `agentFeatures` and `pendingConfirms` on the same
serial child, so those took ≈4.9 s on the first-run screen.
**Fix:**
- Run the open project's snapshot first.
- Start `refreshProjectTeams` after `afterSnapshot()`, 2 at a time.
- Skip the forced second sweep on Open app when the first one is under 10 s old.

**Expected:** the board is ready ≈1–4 s sooner on a machine with many projects.

**Done (perf-store):** `refreshAll` awaits only the open project's snapshot (projects, team, workspaces, tabs, panes,
host), runs `afterSnapshot()`, then starts `refreshProjectTeams()` without awaiting it. The sweep reads **one project at
a time** (was 4; 2 at a time measured too slow, below). It is throttled per connection: a new connection always sweeps, a reset or re-check within
`projectTeamsMinMs` (10 s) does not, and a forced call while a sweep runs joins it, so FirstRun's focus re-check
(`refreshAll().then(refreshProjectTeams(true))`) reads each project once, not twice.

**Measured (headless, perf-store):** the same serial mock as C2's (14 running projects, `team_status {project}`
470 ms each). First run: connect with no project, FirstRun's sweep starts when the list shows, and Open
(`setProject`) is pressed 0/150/300/450/600/900 ms later, each on a fresh host; the time runs from the press until the
open project's board and tasks are set. Reopening: `connect(machine, project)` until the same.

| Open → board usable (ms) | first run, Open at 0 / 150 / 300 / 450 / 600 / 900 ms | reopen |
|---|---|---|
| parent (`f16fb3d^`: sweep inside `refreshAll`, 4 at a time) | 4 / **1945** / 1854 / 1703 / 1554 / 1253 | 34 |
| perf-store's first commit (`f16fb3d`, 2 at a time) | 4 / **1004** / 913 / 762 / 611 / 317 | 34 |
| this change (one at a time) | 4 / **534** / 442 / 292 / 143 / 313 | 35 |

On a serial host a wider sweep is no faster in total, and the board's `team_status` waits for every sweep call already
sent: 2 at a time can cost up to 2 × 470 ms, so the sweep now reads one project at a time, and at worst one call is
ahead of the board. **Board usable <1 s holds** (worst ≈0.55 s); the test asserts <1 s for every press and for
reopening. **What it doesn't prove:** the mock's costs are fixed; the profile saw single `team_status {project}` calls
up to 4.9 s on a busy project, and one of those ahead of the board would still delay it by its length. A real-host run
is still worth doing.

### C6. `views` recomputes 9×/s and rebuilds every agent's object. Fix now, M
`agentModel.ts`:
- The `clock` ticks every 1 s while any output is recent.
- `lastOutput` is copied on every `pane_change:output` batch, once per `events_wait`.
- Both are inputs of `views`, which builds new `AgentView` objects, so every consumer renders again even when nothing
  visible changed.

**Fix:**
- Split the time-dependent part (working → idle after `workingWindowMs`) into a small per-agent `computed`.
- Keep `views` structurally stable: reuse the previous object when its fields are equal.
- Record `lastOutput` only for agent panes of the open project (today every pane's output is recorded and
  `scheduleCheck`ed, including the board TUI pane: the 8 hidden `w1:p2` reads).

**Expected:** fewer renders in the sidebar, the Inbox and the board header. This reduces jank; it does not stop a
freeze.

**Done (perf-agent-model):** `views` no longer reads the clock. A `recentPanes` computed (equal lists kept) carries the
working window, and equal `AgentView` objects and lists are reused (`sameFields`); `attention` keeps equal item lists.
`lastOutput` is recorded only for the open project's agent panes, at most once per second per pane (`outputStampMs`).
Other panes' output and program_status events (the board TUI pane) are neither recorded nor parsed.

### C7. Kanban/List toggle 430–540 ms on 90 tasks. Fix now, M
Both layouts render every card. Queued held 77–93 cards.
**Fix:** render the first ≈30 cards per column and load more as the user scrolls (or "Show 63 more"), and key `Each`
by task id so a `task.added` adds one card.
**Expected:** the toggle takes <150 ms, and `task.added` no longer rebuilds the column.
**Done (perf-board):** `kanbanModel.PAGE` = 30. Each Kanban column and the List render the first 30 cards/rows, then
"Show N more" (toggles to "Show fewer"). Both were already keyed by task id through `heldList`. Headless test run on
91 Queued cards (`board.long.entry.tsx`), press → first card/row drawn, harness polling included: capped toggle
128–164 ms each way; with every card rendered, Kanban took 230 ms. Not yet measured on a real host.

### C8. Lists move under the pointer (seen again: F5)
The sidebar re-sorted between two clicks and opened the wrong agent twice. The board's Queued column shifted when
t005 finished, so a click meant for one card hit the next one. This is not raw speed, but users read it as lag or
misfire. See `v6-FRICTION.md` F5 for the fix.

## 3. What needs jonggrang 0.52 and what the app can fix now

| Item | Now, in the app | Needs 0.52 (stdio concurrent requests + pane stream) |
|---|---|---|
| C1 palette freeze | ✅ all of it | — |
| C2 event latency | a shorter debounce and parsing at once save 0.2–1.2 s | push events / concurrent stdio remove the ≈575 ms cadence |
| C3 pane polling | ✅ stop watching with transcripts; 1 Hz deltas | pane stream (gap 27/44) replaces polling entirely |
| C4 pane_list refetch | ✅ debounce, patch, scope | — |
| C5 startup sweep | ✅ reorder and defer | concurrent stdio lets the sweep run beside the snapshot |
| C6 views churn | ✅ | — |
| C7 long board lists | ✅ | — |
| Serial queueing in general (gap 28) | C3–C5 cut the queue a lot | concurrent requests make a click independent of polls |

**Suggested order:** C1 (S, the worst user-visible freeze), C3 + C4 (the serial queue), C5, then C6/C7.

## 4. Re-check on jonggrang 0.52.0 (t8, 2027-01-01)

**Stack.** Host jonggrang 0.52.0 (b312b4f, candi 0.9.5) over local stdio, which pushes events
(`pushes_events=true`). App at `5c5490e` (sdk-052, its app side t7, and stable-e2e), no uncommitted files under `app/`.

### Core flows: 14/14 pass
`scripts/e2e-real/run.sh` (E2E_OUT in the scratchpad, so the shots aren't committed). Connect + open 9.9 s, goal → lead
6.7 s, task in Kanban/List 11.4 s, live Conversation 8.5 s, approval card Allow once 15.0 s, plain question delivered
2.3 s after Return, queued message delivered, Stop, drawer diff, Approve → done on the host, switch project and back,
Inbox = host prompts, palette opens in 284 ms and filters in 234 ms, quit + relaunch goes straight into the project. The
config folder was restored and its sha256 verified. The only note is the one the run already reported: after Stop
interrupted worker-1 (3.1 s), the **host** kept reporting it `working` for 23 s or more, so the app showed Working and a
Stop button. That is host state, not the app.

### Event → UI latency (C2 method, split into its two parts)
**Host part, real host.** A probe outside the repo (`jg_bridge` built against the same SDK revision, its own app and key
folders for the measured runs) ran on a throwaway project started with
`jonggrang up -s <own session> --lead claude:haiku --no-kickoff`. It subscribes to `task` events, then sends
`task_add` 40 times at 300–900 ms intervals. The time runs from sending the call to the event's arrival in the bridge
(`Remote::subscribe`, the same feed the native `next_events` uses on a pushing host), so it includes the host's own
`task_add` work. Afterwards the team was stopped and the project forgotten and deleted.

| host event → bridge (ms), n | p50 | p90 | max | sorted |
|---|---|---|---|---|
| 0.51 `events_wait` (§1, for comparison) | ≈300 (0–600 by phase) | ≈575 | 681 | |
| 0.52 push (`events/subscribe`), 40 | **23** | **139** | 551 | 20×4, 21–26×29, 32, 42, 130, 139, 230, 391, 551 |
| 0.52 `events_wait` long-poll, 20 | 40 | 146 | 436 | 35–48×13, 138–146×5, 436 |

The ≈575 ms cadence is gone. The two slowest push samples (391, 551) are the host taking 373/535 ms to answer
`task_add` itself: the event followed the answer by 16–18 ms. On 0.52 even the long-poll answers as soon as the event
comes.

**App part, headless.** `store.perf.test.tsx` C2 on `5c5490e`: delivery → board move **p50 55 / p90 56 ms** (the 50 ms
`teamDebounceMs` plus the 2 ms `team_status`), the same as perf-store. Its mock still serves `events_wait` on the 0.51
575 ms grid, so its "total" (p50 408 / p90 547 this run) no longer describes a 0.52 host. Only the app part carries
over.

**Total on 0.52** (host part + app part):

| event | p50 | p90 | target <150 ms |
|---|---|---|---|
| ledger event with `data.delta` (patched in place, app ≤1 ms) | ≈24 | ≈140 | ✅ |
| delta-less event (`team_status` after the 50 ms debounce) | ≈78 | ≈195 | ✅ p50; p90 over by ≈45 ms, and 2 of 40 over 400 ms from the host's own slow answer |

**What it doesn't prove:** the host part was measured without a busy team (one idle haiku lead), and the app part
headless, not end to end in a window. Neither the app's pixels nor xdotool were in the timed path. On a busy host the
slow `task_add` answers (2 of 40 here) will be more common.

**Follow-ups (proposed to the lead, not done here):**
- Give the C2 perf test's mock a 0.52 push profile (events delivered at once), so its total asserts <150 ms.
- On a pushing host, delta-less `task.*` events are the only ones waiting for the debounce. Patching them from the event,
  or a shorter debounce, would bring their p90 under 150 ms.
  Both done in §5.

## 5. Delta-less task events patched from the event (latency-052, 2027-01-01)

**Change.** `applyTaskEvent` (`app/src/store/delta.ts`) moves a card from a delta-less `task.*` event's own fields:
the kind gives the status (jg-core's `tx_set` before each `tx_emit`: claimed, running, resumed → running, waiting,
approval, done, review, blocked, rejected → queued, queued, cancelled, added → queued), the event's agent gives the
assignee for claimed/running/resumed/waiting (mapped from its id to the name team_status uses), and `task.added`'s
`data.title` adds a new card. The agent's current `task` follows. `team_status` is still re-read after the 50 ms debounce,
now only to fill in what the event lacks (deps, leases, agent rows). Kinds that change no status (note, split, handed,
reverted, commit_*) and unknown tasks still wait for `team_status`. This applies on every host, not only pushing ones:
the event is the newest state either way.

**App part, headless** (`store.perf.test.tsx` C2, same method as §4, n=16): delivery → card moved **p50 1 / p90 1 ms**
(was 55 / 56). The test now has two profiles: `0.51` (events_wait on the 575 ms grid: total p50 362 / p90 482 ms, all of it
the grid) and `0.52-push` (batches delivered when emitted), which asserts 139 ms (§4's real-host p90) + the app's p90
< 150 ms.

**Total on 0.52** (§4 host part + new app part):

| event | p50 | p90 | target <150 ms |
|---|---|---|---|
| with `data.delta` | ≈24 | ≈140 | ✅ (unchanged) |
| delta-less `task.*` of a status-changing kind | ≈24 | ≈140 | ✅ (was ≈78 / ≈195) |

**Not re-run:** the real-host probe (host event → bridge). This task changed only the app, so the host part is still
§4's. The 2 of 40 samples where the host itself took over 350 ms to answer `task_add` stay over the target whatever the
app does.

**Saved machine.** Opening a project never writes `stdio-machines.json`: in the bridge only the Machine page's
`set_machine_session`, rename, forget and adding a machine write it. Session follows use `follow_session`, held in
memory. The 18:32 write came before v6-session-scope landed (18:43). On 2027-01-01 23:12 the real file had no
`session`. `store.test.tsx` "opening projects never writes the saved machine" checks a relaunch into another session's
project, two switches and the next launch.
