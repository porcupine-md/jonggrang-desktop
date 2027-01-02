---
id: 01MB88YX512P9VKFE2VGYQ9E5P
kind: convention
title: Board card ⋯ and column ⋯ show on hover; tests must app.hover the card first
about:
- app/src/screens/board/**
links: []
supersedes: []
by:
  agent: a38
  task: c4-board-drawer
  branch: main
created: 2027-01-01T09:23:12Z
---

board-card-<id>-menu-button renders only while the card is hovered, its menu is open, or its drawer is open. In tests, call app.hover("id:board-card-<id>") before pressing it. Column menus are board-col-<col>-menu-button with items collapse, sort-board, sort-updated, sort-id, and show-all (Done only).
