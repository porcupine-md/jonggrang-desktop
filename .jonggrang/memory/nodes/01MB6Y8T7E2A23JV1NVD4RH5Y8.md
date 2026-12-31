---
id: 01MB6Y8T7E2A23JV1NVD4RH5Y8
kind: gotcha
title: PaneView soft wrap shrinks the font so the widest box row fits (boxFontSize), floor 70 %
about:
- app/src/screens/panes/PaneView.tsx
- app/src/screens/panes/panes.test.tsx
links: []
supersedes: []
by:
  agent: a17
  task: v3fix2-terminal
  branch: main
created: 2026-12-31T20:57:08Z
---

Tests that read the pane-grid font must expect that: a 120-col box fits at 9pt in a ~700pt desktop pane. Below the floor the font stays put and the box scrolls. A viewport under 640 is the phone layout (LivePane), not AgentView.
