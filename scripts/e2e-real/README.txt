Real-host end-to-end run of the desktop app
===========================================

    scripts/e2e-real/run.sh [--keep] [--only 2,5,9] [--frozen] [--wait]
    scripts/e2e-real/run.sh --robust [--minutes N] [--idle] [--keep] [--wait]

The first form runs the 15 flows below. The second is the robustness run (see "Robust mode").

Either form also takes --driver PY: that python script runs in place of e2e.py, with the same JSON
argument (it may import e2e.py's Run for flow 1), e.g. design/stable/send-scroll/sendscroll.py.
E2E_WORKERS sets `up --workers` (default claude:haiku, e.g. "claude:haiku,pi"); E2E_STORAGE is a
storage.json to start the app with (e.g. '{"jonggrang.scrollTrace":"1"}').

One run at a time (lock)
------------------------
Never run two of these at once, on this host, in either mode. Every run backs up and restores
~/.config/jonggrang-desktop (and --frozen rewrites ~/.cache/jg-e2e/frozen), so overlapping runs
restore each other's stale state; that once put a dead session back into stdio-machines.json
after the lead had reset it. run.sh enforces it with a global lock: flock on
$XDG_RUNTIME_DIR/jonggrang-e2e.lock (E2E_LOCK to change; ~/.cache when XDG_RUNTIME_DIR is unset),
taken before anything else and held through teardown. A second run prints who holds it (pid,
start time, args, from jonggrang-e2e.lock.owner) and exits with code 3; with --wait it waits for
the lock instead. Long-lived children (Xvfb, the app, the team's session, the python drivers) do
not inherit the lock, so a leftover process can't keep it. The lock goes with the process: a
killed run frees it at once, and there is no stale lock file to delete.

Needs: jonggrang (with candi), claude signed in, nsh, Xvfb, xdotool, ImageMagick (import),
python3. No other dependencies. It costs a few haiku turns.

What it does
------------
1. Backs up ~/.config/jonggrang-desktop (cp -a + sha256 of each file). Only XDG_DATA_HOME is
   isolated (a temp folder), so the app's First run really is a first run, and jonggrang's own
   project registry stays visible to the operator child.
2. Creates a throwaway git project jge2e-<stamp>-<rand> in $E2E_BASE (default $TMPDIR or /tmp),
   with .claude/settings.json allowing jonggrang's MCP tools and a few harmless commands (and
   denying review approve/reject, so only the app approves). Starts the team in a candi session
   of the same name: `jonggrang up --lead claude:haiku --workers claude:haiku --ask`, then
   registers a reviewer with no pane, so a passed task waits in `approval`.
3. Starts Xvfb on a free display and `nsh run` in app/ (E2E_APP_DIR to change; --frozen runs a
   frozen copy of HEAD instead, see Robust mode). The window is
   1280x800 at (0,0); e2e.py's coordinates assume that.
4. e2e.py drives the app with xdotool and checks each flow by state: a read-only operator
   connection scoped to the project (team_status, task_list, task_get, agent_transcript,
   pane_read, diff), the app's Storage files (jonggrang.lastOpened in storage.json + storage.log) and window pixels. Each flow is
   PASS/FAIL with its time and a screenshot.
5. On exit (also on failure or Ctrl+C): the app and Xvfb are stopped by saved PID, the team with
   `jonggrang down --yes`, the project is forgotten and deleted (--keep keeps the folder), and the
   config folder is restored file by file, never wholesale (no rm -rf):
   - a file whose sha equals the backup's is left alone;
   - a file that differs AND was written after the run started is restored from the backup;
   - a file that differs but is older than the run start is left as is (someone else put it
     there) and the backup is kept;
   - stdio-machines.json is never restored over a changed file: the user or the lead may have
     reset it during the run. It is logged and the backup kept;
   - a file removed during the run is put back (except stdio-machines.json); a new file is left.
   Each decision is a "- config:" line in the console and in the report's Teardown section.

Output: design/stable/e2e-<stamp>/report.md, the shots and app.log (E2E_OUT to change).

The last line printed is the candi session name. `jonggrang down` stops a per-project session
that is left empty by itself; if `jonggrang runtime session list` still shows it, a worker sends
the name to the lead, who stops it (workers can't).

Flows
-----
 1 connect + open project: First run preselects the most recently used running project, and busy
   real projects outrank the throwaway one, so it clicks "Show all", filters by the throwaway name
   and picks that row, then Open app; Trust all answers Claude's trust dialogs
 2 send the goal to the lead from the Board's "What should the team build?" card
 3 the lead's task appears in Kanban and in List
 4 open worker-1 (palette, @worker-1): the Conversation redraws as its transcript grows
 5 ask it to run `rm -rf e2e-perm-check` (read-only commands and mkdir don't prompt): the approval card appears; Allow once from the card
 6 a plain question is sent at once (in the transcript within seconds) and answered
 7 a message typed while it runs a 25 s python3 sleep is queued, then delivered and answered
   (Claude Code refuses a standalone `sleep N`; the project settings allow `python3 -c`)
 8 Stop worker-1 from the palette interrupts a 120 s sleep. App side (pixel probe of the composer's
   Stop button, shots before/after): within 3 s of Return it reads "Stopping…" (its esc chip goes)
   or is gone, and it is gone within 5 s after the interrupt shows in the transcript or pane, even
   while team_status still says working (that host state is only noted)
 9 the task drawer (palette, #<task>) shows the diff on its Changes tab
10 Approve in the drawer: the task is done on the host
11 palette "Switch to" another running project and back: "Switch to" alone scopes the app to it,
   so lastOpened must change with no other click (a regression that only opens the project page
   fails the flow)
12 the Inbox "Needs you" cards equal the host's prompts + approvals; the sidebar badge agrees
13 the palette opens and filters in under a second (screen polling)
14 quit (Ctrl+Q, then TERM) and relaunch: no First run, straight into the project
15 (runs before 14) a shell of the app's own: palette "New shell" (on 0.54 pane_list must name it
   "shell N"), click the
   terminal, type `echo hi` (pane_read shows `hi` on its own line: typing needed no candi
   confirm); `stty size` typed in it before, after shrinking the window to 1100x680 (still the desktop layout) (smaller:
   pane_resize followed the view) and after restoring 1280x800 (the first size again); a second
   New shell (pane_list names the two apart; shot shell-two-rows shows "shell 1", "shell 2" once
   each, checked by eye); then Close Shell… (the second shell) from the selected sidebar row's
   context menu and the dialog: the pane is gone

Caveats
-------
- It runs the app from the live checkout. When another agent's unsaved work breaks the build,
  the nsh dev server opens an error window over the app; the script unmaps it and notes it in
  the report. The dev server's "Update ready" pill can also appear over the toolbar.
- Pixel checks assume the dark theme and the default window size.
- haiku sometimes does more or less than asked; the state checks then fail that flow with the
  reason, and the report keeps going.

Robust mode
-----------

    scripts/e2e-real/run.sh --robust                 # recovery checks + 60-minute busy soak
    scripts/e2e-real/run.sh --robust --minutes 5     # a quick check (about 12 min in all)
    scripts/e2e-real/run.sh --robust --idle --minutes 20   # idle control: no prompts, no recovery checks

Same setup and teardown as the flows (config backup + sha256 restore, throwaway project named
jgrob-<stamp>-<rand>, team, Xvfb), then robust.py instead of e2e.py. Output:
design/stable/soak/<stamp>/ with report.md, samples.csv, soak.json, the shots and app.log.

- Frozen app: --robust runs `git archive HEAD app bridge` extracted into ~/.cache/jg-e2e/frozen
  (E2E_FROZEN_DIR), so other agents' edits can't make the nsh dev server rebuild or reload the app
  mid-run. It is re-extracted only when HEAD changes, and its target/ folders are kept, so only the
  first run after a commit builds for long. Uncommitted work is NOT in it: commit first, or point
  E2E_APP_DIR at the app you want. --frozen does the same for the normal flows.
- Diagnostics: run.sh writes {"jonggrang.diag":"60"} into the app's Storage before launch, so the
  app prints one [jg-diag] JSON line a minute (calls/s per method, JS lag max/p95, connection
  state, the entry count of every store and agent-model cache) plus one per connection change,
  error toast and background error (app/src/store/diag.ts).
- Checks, in order, after flow 1 (--idle skips the recovery ones):
    recovery: operator child KILLed      SIGKILL to the app's `jonggrang mcp --operator` child
    recovery: operator child TERMed      SIGTERM, as a jonggrang upgrade does
        both: online again within ROBUST_RECOVERY_S (5 s), no toast, a new child
    recovery: team stopped and started   jonggrang down + up while the project is open; no toast
    recovery: sleep/wake                 SIGSTOP the app host process for ROBUST_SLEEP_S (60 s),
                                         SIGCONT; if the connection dropped it must be online
                                         within 5 s; the window is there; no toast
    soak                                 every 120 s worker-1 and the lead run a 20 s printing loop
                                         (a worker that left is restarted); one sample a minute
- Samples (samples.csv, one row a minute): app RSS (the nsh `…-linux-host` process under
  `nsh run`, VmRSS), operator child RSS, calls/s, JS lag max/p95, connection state and every
  store./model. entry count from the latest diag tick. nsh has no JS heap API: the entry counts
  stand in for JS heap growth.
- Summary and thresholds (report.md; PASS / WARN / FAIL / INFO, exit 1 on any FAIL):
    RSS growth    least-squares slope after a warm-up (10 min, 1 min for runs under 30 min), as
                  %/h of the mean: FAIL > 20 %/h (ROBUST_RSS_FAIL_PCT_H), WARN > 2 %/h
                  (ROBUST_RSS_WARN_PCT_H). Judged only with 15+ minutes after the warm-up;
                  shorter runs report it as INFO (a few minutes of RSS are allocator noise).
                  Also first vs last 10 minutes (a third of the run when shorter).
    JS caches     WARN if an entry count grew by half (and 10+) after the warm-up
    calls/s, lag  INFO: mean, first vs last, max
    app log       FAIL on any error toast, or a console line (not [jg-diag]) with error,
                  unhandled, rejection, uncaught or panic. Background errors (the quiet path,
                  e.g. calls cut off by a reconnect) are listed as INFO.
- Known: under a busy team the native host's RSS grows about 0.38 MB/min (~5 %/h) while every JS
  cache stays flat; the idle control stays flat. A 60-minute run reports it as WARN, not FAIL
  (design/stable/ROBUSTNESS.md).
- With E2E_APP_DIR pointing at the live checkout's app/, anyone's edit there rebuilds the app
  mid-run and spoils the soak; the frozen copy is not affected.
