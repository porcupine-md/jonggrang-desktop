---
id: 01MB8MR55YAXAHDY9WWFXKD1RJ
kind: convention
title: 'screen.rs: harness tips (is_tip) are stripped from permission cards everywhere except inside the command'
about:
- bridge/src/screen.rs
- bridge/tests/screen.rs
links: []
supersedes: []
by:
  agent: a35
  task: stable-fix-1
  branch: main
created: 2027-01-01T12:49:13Z
---

Claude Code draws 'Tip: auto mode handles these prompts…' between the box title and the command, and sometimes under the Esc/Tab hints. box_body, mcp_box, the raw_box and option_box's trailing-hint skip all drop them. Lines inside the dotted command block are agent text and are kept (anti-forgery, as with the forged-MCP tests).
