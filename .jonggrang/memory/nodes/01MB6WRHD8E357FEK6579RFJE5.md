---
id: 01MB6WRHD8E357FEK6579RFJE5
kind: gotcha
title: 'Real screenshots: nsh test --target linux under xvfb; save to app/target, not the scratchpad (disk quota)'
about:
- app/**
links: []
supersedes: []
by:
  agent: a20
  task: v3fix-icons-avatars
  branch: main
created: 2026-12-31T20:30:46Z
---

Headless nsh test draws nothing. For a real picture, write a temporary test that calls app.screenshot('target/x.png') and run GDK_BACKEND=x11 xvfb-run -a nsh test <file> --target linux. Saving to the /tmp scratchpad fails with EDQUOT. ImageMagick's MSVG renderer cannot preview SVG paths here.
