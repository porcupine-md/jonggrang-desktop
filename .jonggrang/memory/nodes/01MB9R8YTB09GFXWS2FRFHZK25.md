---
id: 01MB9R8YTB09GFXWS2FRFHZK25
kind: decision
title: 'pane_write encoding follows the host version: utf8 on >= 0.53.1, base64 on 0.53.0 (writes_utf8_exact)'
about:
- bridge/src/terminal.rs
- bridge/src/remote.rs
- bridge/tests/**
- app/ext/jonggrang-native/src/lib.rs
links: []
supersedes:
- 01MB9CK71W5BZ8TG19NTSS2X9T
by:
  agent: a35
  task: jg-0531
  branch: main
created: 2027-01-01T23:10:04Z
---

Remote::pane_write asks pane_write_utf8(): the cached caps.write_utf8 from the first ping/host_info version (host_ping records it via note_host_version), else one ping; a failed ping means base64 for that write and isn't cached. pane_write_bytes is always base64 (non-UTF-8 bytes). Mock tests that call pane_write should reply to `ping`; without a reply the write silently goes base64.
