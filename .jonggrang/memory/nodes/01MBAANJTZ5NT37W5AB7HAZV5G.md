---
id: 01MBAANJTZ5NT37W5AB7HAZV5G
kind: fact
title: fake_operator.py words v054 and startup (0.54 host / startup failure)
about:
- bridge/tests/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-054
  branch: main
created: 2027-01-02T04:31:32Z
---

v054 implies v0531 and v053; ping says 0.54.0, pane_open_shell echoes name. Without v054, pane_open_shell given `name` is refused, which proves the bridge drops it. `startup` prints the jonggrang_error line and exits 82 (not_running). Tests: bridge/tests/sdk054.rs.
