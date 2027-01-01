Real-host end-to-end run of the desktop app
===========================================

    scripts/e2e-real/run.sh [--keep] [--only 2,5,9]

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
3. Starts Xvfb on a free display and `nsh run` in app/ (E2E_APP_DIR to change). The window is
   1280x800 at (0,0); e2e.py's coordinates assume that.
4. e2e.py drives the app with xdotool and checks each flow by state: a read-only operator
   connection scoped to the project (team_status, task_list, task_get, agent_transcript,
   pane_read, diff), the app's Storage files (jonggrang.lastOpened in storage.json + storage.log) and window pixels. Each flow is
   PASS/FAIL with its time and a screenshot.
5. On exit (also on failure or Ctrl+C): the app and Xvfb are stopped by saved PID, the team with
   `jonggrang down --yes`, the project is forgotten and deleted (--keep keeps the folder), and the
   config folder is restored and sha256-verified. The report says if it differs.

Output: design/stable/e2e-<stamp>/report.md, the shots and app.log (E2E_OUT to change).

The last line printed is the candi session name. `jonggrang down` stops a per-project session
that is left empty by itself; if `jonggrang runtime session list` still shows it, a worker sends
the name to the lead, who stops it (workers can't).

Flows
-----
 1 connect + open project (First run's Open app; Trust all answers Claude's trust dialogs)
 2 send the goal to the lead from the Board's "What should the team build?" card
 3 the lead's task appears in Kanban and in List
 4 open worker-1 (palette, @worker-1): the Conversation redraws as its transcript grows
 5 ask it to run `rm -rf e2e-perm-check` (read-only commands and mkdir don't prompt): the approval card appears; Allow once from the card
 6 a plain question is sent at once (in the transcript within seconds) and answered
 7 a message typed while it runs a 25 s python3 sleep is queued, then delivered and answered
   (Claude Code refuses a standalone `sleep N`; the project settings allow `python3 -c`)
 8 Stop worker-1 from the palette interrupts a 120 s sleep (the transcript or pane says
   interrupted; a host state stuck on working is noted)
 9 the task drawer (palette, #<task>) shows the diff on its Changes tab
10 Approve in the drawer: the task is done on the host
11 palette "Switch to" another running project, then that page's Board link, and back
   (lastOpened follows; "Switch to" alone only opens the project page, the app stays scoped)
12 the Inbox "Needs you" cards equal the host's prompts + approvals; the sidebar badge agrees
13 the palette opens and filters in under a second (screen polling)
14 quit (Ctrl+Q, then TERM) and relaunch: no First run, straight into the project

Caveats
-------
- It runs the app from the live checkout. When another agent's unsaved work breaks the build,
  the nsh dev server opens an error window over the app; the script unmaps it and notes it in
  the report. The dev server's "Update ready" pill can also appear over the toolbar.
- Pixel checks assume the dark theme and the default window size.
- haiku sometimes does more or less than asked; the state checks then fail that flow with the
  reason, and the report keeps going.
