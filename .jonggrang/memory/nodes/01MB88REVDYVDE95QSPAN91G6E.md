---
id: 01MB88REVDYVDE95QSPAN91G6E
kind: fact
title: 'AgentView props: framed = v5 frame bar (no agent-header), bare = no bar at all (workspace split)'
about:
- app/src/screens/panes/AgentView.tsx
- app/src/screens/agent/Workspace.tsx
links: []
supersedes: []
by:
  agent: a34
  task: t4
  branch: main
created: 2027-01-01T09:19:40Z
---

frame-bar has frame-program, frame-meta (`pane · cols×rows · cwd`, size only in stream mode from feed.screen()), frame-copy, frame-search (frame-find input + frame-find-count), frame-popout (shell.open(paneItem, 'tab')). The unframed LivePane path still uses agent-header.
