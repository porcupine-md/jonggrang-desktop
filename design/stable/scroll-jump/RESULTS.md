# Scroll jump: real-host check with a candi TUI attached (2027-01-02)

Host: jonggrang 0.53.1 (candi 0.9.5). App: live checkout with this task's change. Setup:
`scripts/e2e-real/run.sh` (throwaway haiku team, app under Xvfb, isolated XDG_DATA_HOME) plus
`sidecar.py` next to it. The sidecar attaches a real candi TUI (`jonggrang attach --session S` in
tmux at 160x45) to the run's session and subscribes to every agent pane (`pane/subscribe`, which
never resizes, re-subscribing when a worker comes back in a new pane). Once a second it logs each
pane's size (snapshot, then every `resize` frame) and counts ESC[2J in the pane output.

| Run | Session | App flows (prompts from the app) | Window | Size changes | ESC[2J |
|---|---|---|---|---|---|
| e2e-run1 | jge2e-270102-092011-25298 | 1, 2, 4, 6, 7, 8: all PASS | 150 s | 1 (startup) | 3 (startup) |
| e2e-run2 | jge2e-270102-092339-18820 | 1, 2, 3, 4, 6, 7, 8, 9: all PASS | 110 s (to teardown) | 1 (startup) | 4 (startup) |

**Result: prompts from the connected app did not resize a pane or trigger a full repaint.** In
both runs, from the first prompt (flow 2, goal to the lead) through the goal, the plain question,
the queued message, Stop and the task drawer, no agent pane changed size and no ESC[2J came out.
Sizes: lead 84x41, worker 133x43. The app's own log has no `pane_resize` / focus call.

What the startup events were (in both runs, at t≈13 s, before any prompt):

- The lead pane went from 83 to 84 columns and repainted (ESC[2J) once. At that moment flow 1
  answers Claude's trust dialog, and Claude Code switches to its full-screen (alternate screen)
  UI. candi gives the scrollbar gutter back to an alternate-screen pane
  (`alternate_screen_reclaims_scrollbar_gutter…` in candi/src/ui/panes.rs), which is a one-time
  1-column change. This is not the geometry flip: the rows never changed, and it happens once per
  agent start, not on each prompt.
- Each worker pane repainted once when Claude started in it (run2: the worker came back as w1:p4
  at 09:24:20 and repainted once at 09:24:22). No size change.

Gaps, said plainly:

- The positive control (a second TUI at 120x36 types one key, which should flip sizes as in
  jonggrang2's repro) ran after run.sh had torn the team down in both runs, so it measured
  nothing (0/0). jonggrang2 reproduced the two-TUI flip on its side. The sidecar's control needs
  a run that outlasts its window.
- Screens: the app's shots are in e2e-run*/ (NN-*.png). The TUI is captured as text every 30 s
  (sidecar/tui-*.txt); no pixel shot of the TUI.

Files: e2e-run*/sidecar/sizes.csv (pane sizes once a second), repaints.csv, summary.txt,
sidecar.log, report.md (the app flows), run.log.

## The real cause, fixed: no plain-text scrollback reads (task no-lines-read, 2027-01-02)

Host: jonggrang 0.53.1 (candi 0.9.5), where a plain-text `pane_read` of scrollback makes candi
wheel-scroll an idle full-screen agent to harvest its history (jonggrang2
operator-no-geometry-claim-3). Session `jgsj-102553`: a throwaway pi team (`jonggrang up --lead pi
--workers pi`; the pi lead stopped its worker, so one idle pi agent, w1:p1), a candi TUI attached
in tmux at 160x45. Driver: `bridge/tests/real_scroll_jump.rs` (ignored; `JG_REAL_SESSION`,
`JG_REAL_ROOT`), run under the e2e flock. It counts the bytes pi writes (its `pane/subscribe`
stream) in each phase:

| Phase | Reads | pi output |
|---|---|---|
| idle, no reads | none, 10 s | 0 B |
| before: what the app sent until now | plain `pane_read {lines: 40}` every 2 s, 20 s (10 reads) | **815 032 B** |
| after: the app's reads through the bridge now | 593 `Remote::pane_read` calls in 120 s: `lines: 400` at 4 Hz, `lines: 60` and `screen: true` at 1 Hz | **0 B** |

The test passes (after ≤ the idle rate + 1 KB). Not covered: the full app under Xvfb (run.sh starts
a claude team and its flows). The bridge is the one path every app `paneRead` goes through, so
the driver runs the same code as the app.
