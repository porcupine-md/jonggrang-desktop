Terminal text fixtures for src/screen.rs (detect_needs_input, parse_transcript).

Real captures, read-only through the operator's pane_read on a local host
(never typed into), sanitized (home dir, user name, hostnames, IPs):

  claude-working.screen.txt   Claude Code 2.1, mid-turn: spinner line, collapsed tool
                              summaries, a ⎿ result, the input box and status line
  claude-idle.scroll.txt      Claude Code 2.1 lead, scrollback: [Link] prompts, ● replies,
                              ✻ turn-end lines, ※ recap, the empty input box
  pi-working.screen.txt       pi, mid-turn: $ commands, write, "Took", "── ⠏ Working ──",
                              the footer (cwd, tokens/cost/context)
  pi-idle.scroll.txt          pi, idle: $ commands, codemode, ✓ tool lines, footer

*.synthetic.* files are written by hand in the same layout: no agent on the
capture host ran with permission prompts on (all used bypass), so the
permission box, a (y/n) prompt and a trailing question had no live sample.
Replace them with real captures when one is available.
