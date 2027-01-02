---
id: 01MB7XE347FE0AG782JCTRBXTB
kind: gotcha
title: 'Claude Code live area: indented ''Running cmd… · 2s'', ''⎿ $ cmd (3s)'', ctrl+b hint, ''⎿ Tip'' under spinner, ''· summary'''
about:
- bridge/src/screen.rs
- bridge/tests/screen.rs
links: []
supersedes: []
by:
  agent: a34
  task: v4-shots-2
  branch: main
created: 2027-01-01T06:01:46Z
---

parse_claude handles these now (bridge/tests/screen.rs claude_live_running_command). The Running head is only taken outside an open Tool's output. Soft-wrapped terminal lines are still kept as hard newlines in message text.
