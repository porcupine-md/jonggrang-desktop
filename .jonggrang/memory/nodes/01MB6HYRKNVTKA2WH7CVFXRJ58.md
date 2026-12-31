---
id: 01MB6HYRKNVTKA2WH7CVFXRJ58
kind: module
title: 'Pane content: stream.ts createPaneFeed → vt.ts VtScreen + TerminalRenderer → PaneView source'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a13
  task: pane-ansi-stream
  branch: main
created: 2026-12-31T17:21:55Z
---

Controller c.feed: mode() stream|poll|idle, text(), cols(), revision(), older(), palette(), source. PaneView props cols/revision/palette/onOlder/hasOlder/feedMode; hidden testID pane-feed shows the mode. Stream errors fall back to store.watchPane polling; 'unsupported:' errors are remembered per pane.
