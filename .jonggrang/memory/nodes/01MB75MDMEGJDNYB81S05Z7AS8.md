---
id: 01MB75MDMEGJDNYB81S05Z7AS8
kind: gotcha
title: 'Stdio `jonggrang mcp --operator` answers requests serially: events_wait blocks everything else in that process'
about:
- bridge/src/stdio.rs
- bridge/src/transport.rs
links: []
supersedes: []
by:
  agent: a24
  task: stdio-transport
  branch: main
created: 2026-12-31T23:05:48Z
---

Measured on 0.48: a ping sent after a 4 s events_wait was answered after it. StdioTransport therefore runs LONG_POLL_TOOLS in a second child (lazy). Push events exist over stdio only if initialize advertises capabilities.experimental."jonggrang/events"; the bridge does not, so Remote::subscribe long-polls.
