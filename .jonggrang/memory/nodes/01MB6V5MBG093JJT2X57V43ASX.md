---
id: 01MB6V5MBG093JJT2X57V43ASX
kind: fact
title: 'Real screenshots: xvfb-run nsh test --target linux with app.screenshot(path)'
about:
- app/**
links: []
supersedes: []
by:
  agent: a17
  task: v3-foundation
  branch: main
created: 2026-12-31T20:02:58Z
---

Headless nsh test draws nothing. A throwaway test calling await app.screenshot('/abs/path.png') run as `GDK_BACKEND=x11 xvfb-run -a nsh test <file> --target linux` (≈25s) gives a real PNG to compare with design/previews.
