---
id: 01MB6HWDYDESG4EMAXBAY5DGMB
kind: module
title: 'shell/HostLayout.tsx: host tabs (0.48) mirror candi tabs; nav TabState.host marks a mirror tab'
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a15
  task: layout-tree-ui
  branch: main
created: 2026-12-31T17:20:39Z
---

nav.openHost(tabId, items, focus) makes or selects a TabState with host=tabId; its items follow the host panes in tree order (syncHost from HostTabView, deferred with queueMicrotask). nav.appTabs() excludes mirrors; show() never splits into or reuses a mirror tab. hostTabsOn(store) = online && supports('layout_get') && tabs exist. Helpers: treeOrder, shapeOf (Each key so ratio changes don't remount panes), tabPanes, paneItem, slug (w1:t1 -> w1-t1 for testIDs).
