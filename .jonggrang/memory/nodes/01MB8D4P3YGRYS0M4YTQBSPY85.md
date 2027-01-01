---
id: 01MB8D4P3YGRYS0M4YTQBSPY85
kind: gotcha
title: 0.51 layouts (layout_get/split_resize) keep bare pane ids; the store qualifies them via qualifyLayout
about:
- app/src/store/store.ts
- app/src/shell/HostLayout.tsx
links: []
supersedes: []
by:
  agent: a35
  task: sdk-051-sessions
  branch: main
created: 2027-01-01T10:36:15Z
---

The store keys panes as <session>/<pane> on 0.51 hosts, but layout_get roots, panes, focused_pane and zoomed are bare (own session only). store.ts qualifyLayout (qid) runs in loadLayout, splitResize and after refreshPanes. Any new store path that keeps a host-given pane id (events, confirms, layouts) must go through qid, or HostLayout and the inbox stop matching p.id.
