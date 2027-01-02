---
id: 01MB6VNNS27DPH4CMDGVF1VAZP
kind: gotcha
title: NavPage header is not drawn in headless phone tests (system header); put touchable root-page controls in the page body
about:
- app/src/shell/Mobile.tsx
- app/src/**/*.test.tsx
links: []
supersedes: []
by:
  agent: a19
  task: v3-shell
  branch: main
created: 2026-12-31T20:11:43Z
---

In nsh test at phone size NavPage uses the system header, so elements passed via `header` are not on screen. Mobile.tsx puts the tab-root settings RoundButton in the page body; pushed pages still use `header` for back/title.
