---
id: 01MB5ZGB0MFQDMJCPV4WB86VQ9
kind: convention
title: 'Screen tests: a <screen>.entry.tsx mounts the screen over setStore(new MockBackend(), FAST) with a stub ShellApi'
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a4
  task: screen-board-v2
  branch: main
created: 2026-12-31T11:59:28Z
---

See src/screens/board/board.entry.tsx: layout computed from windowSize(), shell.open records itemKeys into a Text testID="opened". A second entry sets mock.setConn({mode:'read-only'}) after connect for read-only tests. Test code cannot reach the entry's mock directly.
