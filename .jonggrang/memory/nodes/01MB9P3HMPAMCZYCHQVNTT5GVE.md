---
id: 01MB9P3HMPAMCZYCHQVNTT5GVE
kind: fact
title: 'API_GAPS audited on 0.53: OPEN left are 23, 29, 31 opencode, 32 keys, 34, 37, 45 name, 50, 51'
about:
- bridge/API_GAPS.txt
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a35
  task: gaps-audit-053b
  branch: main
created: 2027-01-01T22:32:10Z
---

Upstream asks went to the lead. #51 (pane_write whitespace) is fixed in 0.53.1: drop the base64 workaround only once the installed host is 0.53.1+. #50 needs `pending` on the SDK NeedsInput; until then keep restore_needs_input_pending.
