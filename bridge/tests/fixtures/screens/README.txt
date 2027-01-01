Terminal text fixtures for src/screen.rs (detect_needs_input, parse_transcript).

Real captures, read-only through the operator's pane_read on a local host
(never typed into), sanitized (home dir, user name, hostnames, IPs):

  claude-working.screen.txt   Claude Code 2.1, mid-turn: spinner line, collapsed tool
                              summaries, a ⎿ result, the input box and status line
  claude-idle.scroll.txt      Claude Code 2.1 lead, scrollback: [Link] prompts, ● replies,
                              ✻ turn-end lines, ※ recap, the empty input box
  claude-lead-real.scroll.txt      Claude Code 2.1.336 lead, operator pane_read {lines: 200}:
  claude-reviewer-real.scroll.txt  starts mid-item; [Link]/board/review-request prompts; a stop
  claude-worker-real.scroll.txt    hook under ⎿; collapsed summaries with ⎿ $ cmd; ※ recap; ⚠/✘
                                   notices; the banner; `● Running …` mid-turn (worker)
  pi-working.screen.txt       pi, mid-turn: $ commands, write, "Took", "── ⠏ Working ──",
                              the footer (cwd, tokens/cost/context)
  pi-idle.scroll.txt          pi, idle: $ commands, codemode, ✓ tool lines, footer

*.synthetic.* files are written by hand in the same layout: no agent on the
capture host ran with permission prompts on (all used bypass), so the
permission box, a (y/n) prompt and a trailing question had no live sample.
Replace them with real captures when one is available.

  claude-permission-bash-dotted.synthetic.screen.txt  the newer Bash box (2.1.3xx): the command
                              between dotted ╌ rules, "This command requires approval", 4 rows
  claude-permission-mcp.synthetic.screen.txt          an MCP tool box ("Tool use", `… (MCP)`)
  claude-trust-folder.synthetic.screen.txt            the "trust this folder" dialog as the real
                              0.50 host drew it (transcribed from a screenshot): a cursor list
                              without numbers

claude-permission-mcp-{current,linksend,taskadd}.synthetic.screen.txt are typed
from the v6 dogfood captures (design/previews/v6/57-missed-prompt.png,
61-linksend-as-command.png): Claude Code 2.1.3xx MCP boxes with `server — Name
Tool: (MCP)`, arguments between dotted rules and `About the … Tool:` + │
description. taskadd has a 30-line box (a long goal).

*.real.screen.txt are live captures (tmux capture-pane) of Claude Code 2.1.336 in
manual mode with a stub MCP server named `jonggrang` (task_add, link_send); only
the working folder is replaced by /home/user/code/app:

  claude-permission-mcp-taskadd.real.screen.txt   task_add with a long goal: dotted rules at
                              column 0, long string values drawn as `│` blocks
  claude-permission-mcp-linksend.real.screen.txt  link_send (to, message)
  claude-permission-bash-forged-mcp.real.screen.txt  a Bash box whose command prints
                              `Tool use` / `jonggrang - task_list (MCP)` / `About the …
                              Tool:`: must stay a Bash command (v6 review). Its option 2 is
                              "always allow access to <dir> from this project".
