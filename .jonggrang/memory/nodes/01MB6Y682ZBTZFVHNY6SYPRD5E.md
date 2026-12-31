---
id: 01MB6Y682ZBTZFVHNY6SYPRD5E
kind: fact
title: Host tab rename is in the tab's right-click menu (htab-ctx-<id>, item htab-rename-<id>)
about:
- app/src/shell/HostLayout.tsx
- app/src/shell/shell.test.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3fix2-shell
  branch: main
created: 2026-12-31T20:55:43Z
---

No pencil on the active tab any more. Tests: app.rightClick('id:htab-w1-t1') and then press id:htab-rename-w1-t1; read-only disables the item (press throws ERR_NSH_TEST_DISABLED).
