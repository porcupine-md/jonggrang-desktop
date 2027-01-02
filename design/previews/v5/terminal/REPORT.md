# Real-host check: interactive terminal + New shell

Host: jonggrang 0.51.0 on this computer (local stdio, operator in **control** mode). App: `nsh run`
from the shared checkout under Xvfb 1440x900, driven with xdotool. Throwaway project
`jgterm-w4-05187` (~/KOKO/jgterm-w4-05187), started with `jonggrang up --lead none`; the two workers from
the global config were stopped at once. Shots 01–05 are from terminal-tty (mock/agent panes);
10–17 are from this run.

## Verdict

Opening shells works. **Typing into a shell does not work on a control-mode host unless someone
is attached to candi.** The host refuses every `pane_send` / `pane_keys` to a pane that is not an
agent's with `confirm_nobody` ("nobody attached to confirm"). A candi client attached to the
operator's session (here the project's session, `--session jgterm-w4-05187`) has to answer.
`pane_close` of a shell is refused the same way. So `ls`, Ctrl+C, arrow-up history, Tab
completion and `less`/`htop` could **not** be checked on the real host:

- the agent can't attach (nested candi is refused inside an agent pane);
- switching the machine to `mode: full` removes a security confirm, which is the user's call, and
  the lead declined it.

The real fix is upstream (jonggrang op-interactive-tty-4: shells opened with `pane_open_shell`
belong to the connection and need no confirm). Key mapping for agent panes was already covered by
terminal-tty (04, 05).

## What works

| Step | Result | Shot |
|---|---|---|
| New shell, **+** on the sidebar's Shells row | `pane_split` of a project pane, cwd = project root, opens framed and already in focus mode ("Typing into …", blue frame) | 10 |
| Shells section lists it, and opening it from there | opens the same framed view | 13 |
| Palette, "New shell on This computer" | a second shell opens and takes focus | 15, 16 |
| First refused keystroke | exactly **one** call goes out (`pane_send "l"`); focus mode ends; later keys are dropped; the banner says why | 11 |
| Leaving focus with Ctrl+Shift+Esc | leaves with no host call | — |
| Leaving focus with Esc Esc | leaves; the first Esc goes to the pane first (by design) | — |
| "Type in terminal" after a refusal | re-enters focus; the next key is refused again, once | — |
| Close Shell… (sidebar context menu) | confirm dialog, then the host refusal stays in the dialog | 17 |

## Latency (pane output to screen)

Measured by writing a marker line to the new shell's own tty (output only, no input) and polling
the screen with `import` (resolution about 65 ms):

- unfocused: about **380 ms** (3 runs: 401 / 379 / 381)
- focused: about **255 ms** (3 runs: 261 / 255 / 255)

So the focused fast poll works. It is still about a quarter of a second per echo, which will feel
laggy when typing. A pane stream over stdio (API_GAPS) is what would fix it.

## Fixed in this task

- **The refusal banner now says what to do.** It used to read "attach candi there and allow
  operator pane_send and pane_keys (a: this kind)" and didn't name the session or the command.
  Now: "Typing into a shell needs your OK in candi on the host, and no candi is attached there. On
  the host run `jonggrang attach --session <session>`, type here again and press a (allow this
  kind) when candi asks." The session comes from the qualified pane id (`model.ts` `refusalHelp`,
  `paneSession`; `AgentView.tsx`; tests in `terminal.test.tsx`). Shot 14.

## What lags or breaks (not fixed here, outside this task's paths)

1. **A duplicate toast.** Every refusal also raises the raw host error as a truncated red toast
   ("pane_send denied: nobody attached to confirm (no candi…"), next to the clear banner or
   dialog (11, 14, 17). The store's error toast should skip errors the view already explains
   (`confirm_*` codes).
2. **Raw host text in the Close Shell dialog.** The refusal shows in red mono host wording (17).
   It should say the same as the banner: attach with `jonggrang attach --session …` and press
   `a`.
3. **New shell splits repeatedly.** Each New shell splits the focused project pane, so the
   second shell's candi grid is about 30 columns. The 1:1 render shows a narrow column with the
   prompt wrapped (`~/KOKO/j` / `gterm-w4-05187$`) inside a full-width frame (16). A new tab
   (or splitting the largest pane) would give shells a usable width.
4. **Shell names.** The goal says a shell is named "shell". The sidebar shows the terminal title
   instead (`ibnu@temet01bare87: ~/KOKO/j…`), and two new shells look identical (13, 17). The
   sidebar also lists `files`, `changes` and `issues` viewer panes as shells.
5. **The palette shows other projects' panes.** The palette's AGENTS section listed `files` and
   `git` from `~/KOKO/tarsius.clones/new-test` while `jgterm-w4-05187` was open (15).
6. **Wrong sidebar highlight.** With a shell open, the sidebar highlights "Agents" (10–17).
7. **events_history with the project name.** The first `events_history` after connect passes
   `project: "jgterm-w4-05187"` (the name, not the path) and fails with "candi is not running";
   the same call with the path succeeds right after. This was seen in the events log.

## Teardown

App and Xvfb were killed by their saved PIDs. `~/.config/jonggrang-desktop` is unchanged (sha256
checked against the backup). `jonggrang projects forget ~/KOKO/jgterm-w4-05187` has been run. The
lead stops the candi session `jgterm-w4-05187`; the folder can be deleted after that.
