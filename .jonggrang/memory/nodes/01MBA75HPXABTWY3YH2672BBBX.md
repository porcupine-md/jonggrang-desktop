---
id: 01MBA75HPXABTWY3YH2672BBBX
kind: gotcha
title: 'Never send a plain-text pane_read of scrollback: candi ≤0.53 wheel-scrolls idle full-screen agents'
about:
- bridge/src/remote.rs
- bridge/src/tools.rs
- app/src/store/**
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a35
  task: no-lines-read
  branch: main
created: 2027-01-02T03:30:21Z
---

On jonggrang ≤ 0.53 an operator pane_read without screen and without ansi (jg-mcp pads lines to lines+256) makes candi send wheel events to an idle agent with mouse reporting (pi, Claude Code full screen) to harvest its history: every view jumps (one read = ~80 KB of pi repaints). ANSI reads, screen:true reads and pane/subscribe never do. Remote::pane_read / pane_read_with send plain scrollback reads as ansi:true and strip them (remote::plain_of_ansi). Keep it that way, and don't call the raw `pane_read` tool via Remote::call.
