# v6 friction log: one real working session in the app

**Setup (2027-01-01, worker-4).** I ran the app from a HEAD snapshot (`git archive` into a folder outside the
checkout), because the shared checkout's work in progress broke the build ("Build failed: listGroupsOf is not
exported"). It ran on Xvfb at 1440×900 with its own `XDG_DATA_HOME`, so this was a true first launch. The host
was the local jonggrang 0.51.0. I started a throwaway project `dogfood-tally-w4` (goal: a Python `wc`-style
CLI plus pytest tests) in candi session `dogfood-w4`, with a claude:haiku lead and worker. It ran with `--ask`,
so the trust dialog and permission prompts were real. I did every user action in the app, with clicks through
xdotool; the CLI was used only to check what the host saw (events, status).
Screenshots are in `design/previews/v6/`.

**Timeline (wall clock, clicks)**

| Step | Time | Clicks | Notes |
|---|---|---|---|
| First run → board of the new project | 13 s | 4 | show all, pick, scroll, Open app |
| Tell the lead the goal (first try) | — | 2 | failed silently (F1) |
| Trust lead + worker in Terminal | 50 s | 8 | no card (F3); one misclick (F5) |
| Goal sent (second try) | 5 s | 2 | "Sent to the lead" shown |
| Lead plans 2 tasks | ~2 min | 6 | 3 approvals for the lead's own jonggrang tools |
| Worker does task 1 (gate passed) | ~2.5 min | 7 | 5 approvals, one Stop that failed (F2) |
| Worker stuck unseen | ~4 min | 0 | missed prompt (F4) |
| Task 2 | running | 6 | gave up and clicked "Switch to auto mode" |

About **35 clicks and 12 permission answers in 14 minutes** for a 2-task toy. For comparison, Claude Code
desktop or Cursor background agents would need 1–2 clicks to start and 0–3 approvals.

## Ranked friction (worst first)

### F1. Sending the goal while the lead isn't ready fails silently (S)
`09-goal-sent-5s.png`. Both agents sat on the trust dialog. I typed the goal in the Board composer and clicked
**Send to lead**. The host replied `agent_prompt` error *"agent in w1:p1 is not ready (blocked); nothing was
sent"*. The app showed nothing: no toast, no error line, and the text stayed in the box. When I came back to the
Board later, the text was gone, although it was never sent.
**Should:** show the error inline, under the box ("lead is waiting on a trust prompt: answer it first", with an
*Open lead* button), keep the draft, or better, queue it and send it when the lead is ready.

### F2. Stop doesn't work: `agent_interrupt` goes to the wrong candi session (M)
`42-stop-1s.png`. Stop showed a red toast: *"candi is not running: start it with `jonggrang up`…"*. The event
log shows the call went out with `session: v5w5shots`, an old, stopped session, while the team runs in
`dogfood-w4`. Every operator call carried `session: v5w5shots`. Calls with qualified pane ids (`pane_keys`,
`pane_read`) worked, but `agent_interrupt` (and likely other agent-scoped calls) resolve through the
connection's session.
**Should:** scope agent calls by the project's own session: pass it in the call, or use the qualified pane id
(as with pane_keys). It may need an operator fix too (the host should resolve `agent` + `project` to the
project's session): a note for API_GAPS and the lead. The error text is also written for a terminal user, not
an app user.

### F3. Trust dialog: "Needs you" with nothing to act on (S)
`11-lead-open-5s.png`, `12-lead-terminal.png`. The sidebar says "trust this folder" in amber, and the header says
**Needs you**. But Board "Needs you · 0" and the Inbox are empty, and Conversation says *"Nothing in this agent's
scrollback yet."* The trust dialog exists only in the raw Terminal; I had to click it and press ↓ ⏎.
**Should:** treat needs-trust as needs-you everywhere (count, Inbox, board), and show a trust card in
Conversation: *Trust this folder / Exit*. One **Trust all agents in this project** button on the board banner
would save 6 clicks per team start.

### F4. Missed prompt: worker stuck for 4 minutes, nothing showed it (M)
`57-missed-prompt.png`. After parallel tool calls ("Calling jonggrang 2 times…"), worker-1 sat on two stacked
permission prompts (task_current, then lease_list). The host state said `working`. The sidebar showed
"lease_list · now" with a spinner, and there was no card and no Inbox item. I found it only by opening Terminal.
**Should:** when the pane's screen shows a Claude "Do you want to proceed?" box, the app must flag needs-you
whatever the host state says (the Terminal tab already has a "Permission prompt detected" bar: use the same
detector for the agent's state). Report the host-side miss to jonggrang2.

### F5. Lists move under the cursor, so clicks hit the wrong thing (M)
`15-worker-open.png`. Sidebar agent rows re-sort by activity every few seconds. Twice, the row moved between my
look and my click, and I opened the lead instead of worker-1. In the Inbox, when a card is answered or grows,
the next card moves into its place. One click meant for worker-1's "Always allow" sent `2` to the **lead's**
pane (it answered the lead's prompt).
**Should:** keep the sidebar order stable (Linear and Slack keep order and show the state with a badge). Freeze
the layout while the pointer is over a list, and animate removals. A prompt answer must always go to the card it
was clicked on.

### F6. Approval cards show the wrong text for seconds, or mislabel tools (M)
`16-lead-conv-permission.png`, `60-card-parsed-late.png`, `61-linksend-as-command.png`, `27-inbox.png`.
- First render: **"$ Claude needs your permission"** (the notification text) for 5–10 s before the real prompt
  is parsed. The sidebar shows "Wants to run Claude needs yo…".
- A `task_add` prompt renders as *"wants to run a command: $ About the jonggrang — Task Add Tool:"*, with
  "Always allow About the jonggrang — T…".
- A `link_send` renders as a command `$ to: "lead" message: …`. MCP tools say "wants to run a command".
- "Always allow printf *" for a 6-part compound command.
- In one card, "Yes, and switch to auto mode" had key hint `1`, the same as Allow once, and "Allow once" wrapped
  onto a second line (`30-inbox-card-wrap.png`).

**Should:** show "Reading prompt…" until parsed (never the notification text). Name MCP tools properly: *lead
wants to add task "Create tally.py"*, *worker-1 wants to message lead*. Use short button labels: *Allow once ·
Always allow this tool · Auto mode · Deny*.

### F7. Too many approvals: approval fatigue (M)
Under `--ask`, every jonggrang MCP tool (task_list, task_add, task_next, mem_search, link_inbox, link_list,
lease_list, task_current, link_send…) prompts once per agent. That was 12 answers for a toy. After 10 minutes
I clicked "Switch to auto mode".
**Should:** the app should offer *Always allow jonggrang tools for this team* (one click that covers all
`mcp__jonggrang__*`), and explain the autonomy choice at team start. jonggrang could pre-allow its own MCP tools
even in `--ask`.

### F8. Status pills go stale (S)
`44-task-done-stale-pill.png`, `55-worker-stale-pill-markdown.png`, `45-kanban.png`. The agent header stayed
**Needs you** for minutes after the prompt was answered, while the agent worked and even after its task was done.
The board's Done card turned amber "Needs you" (because its assignee was waiting on a prompt for the *next*
thing), while the header said "Needs you · 0". worker-1's sidebar subtitle kept "tally-cli" after the task was done.
**Should:** use one source of state for header, sidebar, board and Inbox. A done card never shows the agent's
needs-you state.

### F9. First run hides the project you just started (S)
`01-first-run.png`, `02-show-all.png`, `04-scrolled.png`. It auto-selected "bayu" (a random project with 1 agent).
The list is sorted by agent count, so the project I had started 2 minutes earlier was 6th, behind "Show all 16".
After expanding, Open app is below the fold. There are two "feat-test" rows with nothing to tell them apart,
and there is no running/stopped marker.
**Should:** sort by last activity and pre-select the most recently started running project. Show
running/stopped. Keep Open app sticky. Offer *New project…* (the host has `projects new`).

### F10. Host-injected prompts look like the user wrote them (S)
`16-lead-conv-permission.png`, `39-worker-conv.png`. The kickoff shows as a giant **You** bubble with raw
`<pasted_content id="ff5e">` tags. Board nudges ("There is a ready task for you: call task_next.") also show as
**You**.
**Should:** render kickoff and board nudges as a small system line (*jonggrang · kickoff*, collapsed), and
strip the tags.

### F11. The queued message says "sends when free" but is sent at once (S)
`41-queued.png`. The chip said "sends when worker-1 is free", but `agent_prompt` went out at click time (Claude
buffered it and ran it after its turn). The chip then disappeared without a trace until the You bubble showed up
a minute later. It worked, but the wording is wrong.
**Should:** say "Delivered · runs after the current turn", and keep the chip until the agent picks it up.

### F12. No feedback that the lead is planning (S)
`24-board`/`33-board` (not kept). After "Sent to the lead", the board went back to the same empty-state card
"What should the team build?" for ~2 minutes, until tasks appeared.
**Should:** show a "lead is planning · 0 tasks so far" line with the lead's live activity and pending prompts
("lead needs approval to add tasks → Review").

### F13. Keyboard shortcuts unclear or not working (S, needs a real WM to confirm)
Under Xvfb, Inbox `1 2 3` did nothing after clicking a card (the terminal got keys after a click, so focus
works). Ctrl+K worked. The palette gives the 2 agents **Ctrl+4 / Ctrl+5** (why not 1/2?). Palette filtering
took 1–3 s to update after typing. The palette has no actions (Message lead, New task, Stop agent, Approve).
**Should:** verify on a real desktop. Filter on each keystroke; number the agents from 1 (move views to letters
or Ctrl+Shift); add agent and task actions.

### F14. Transcript polish (S)
`55-worker-stale-pill-markdown.png`: `**--json:**` renders with literal asterisks (bold around code). A long tool
result line is clipped on both sides ("sed: task tally-cli is now done…"). The drawer "Note" field shows just
the commit hash.

### F15. Diff view (M)
`47-changes.png`: one long solid-green block, no file list or jump between the 3 files. `.jonggrang/memory/`
nodes count as changed files ("3 files" = 1 real file). There is no Approve or line comment on a task without a
reviewer (see "Not tested").

## What worked well
- Opening the project from First run was fast (<1 s to a live board).
- The Inbox layout, with the command, Deny / Always allow / Allow once inline and Open agent, is the right model
  (`27-inbox.png`).
- Conversation: tool rows with a Diff link, inter-agent message cards, the task rail with goal, gate, checks and
  changed files, and a good final summary.
- Queueing: the chip with edit / remove / Send now.
- The task drawer: pipeline, goal, acceptance, leases, learned memory, per-file diff.
- The palette opens instantly and searches tasks.

## Not tested (context budget ran out; next dogfood round)
- Project switch and back, app restart (relaunch state), the shortcut sheet.
- Reviewer approve / reject: the team had no reviewer, so tasks went straight to Done. The app offers no
  user-side approve on a Done task. For a human-as-reviewer flow, the team needs `--reviewer` or a
  "human review" mode.
- Replying to an AskUserQuestion card (the lead asked its question as plain text, and I replied from the Board).

## The 10 changes that would most improve comfort
1. **Never fail silently**: every send or action error shows inline where you clicked, and drafts survive (F1).
2. **Fix session scoping for agent calls** so Stop and interrupt work (F2).
3. **A single needs-you detector that trusts the screen**: trust dialogs, stacked prompts and parallel-tool
   prompts all light up sidebar, Inbox, count and card (F3, F4, F8).
4. **Stable lists**: no re-sorting under the pointer, and answers go to the card that was clicked (F5).
5. **Correct approval cards**: no placeholder text, named MCP tools, short labels (F6).
6. **One-click "trust + allow jonggrang tools" for the whole team** at start, with a clear autonomy choice (F3,
   F7).
7. **Show the lead planning** on the board, with its pending prompts (F12).
8. **System messages are not "You"** (F10); queued-message wording (F11).
9. **First run: newest running project first**, running/stopped marker, New project (F9).
10. **Keyboard and palette**: instant filter, agents on Ctrl+1..9, actions in the palette (F13).
