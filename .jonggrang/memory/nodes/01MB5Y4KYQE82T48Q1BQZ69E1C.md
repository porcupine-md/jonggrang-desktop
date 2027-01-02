---
id: 01MB5Y4KYQE82T48Q1BQZ69E1C
kind: gotcha
title: Replace keeps the node id and its flex slot; 'fill_container not inside flexbox' warning after Replace can be spurious
about:
- design/**
links: []
supersedes: []
by:
  agent: a5
  task: pencil-desktop
  branch: main
created: 2026-12-31T11:35:36Z
---

Swapping plain frames for component refs with Replace(id,{type:'ref',...}) in jonggrang.pen kept ids and positions (screens are vertical layout). The execute warning said fill_container was not in a flexbox, but Get bounds showed the correct 1440/1024 width. Check bounds rather than trusting the warning.
