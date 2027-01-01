---
id: 01MB8AXYXMCM0GWPQ175M8AEV2
kind: gotcha
title: Each without key remounts rows when the list is rebuilt from store views (live host ticks) — breaks hover and clicks
about:
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a38
  task: v5-fix-agent
  branch: main
created: 2027-01-01T09:57:38Z
---

Each keys objects by identity. recipientsOf/filterRecipients build fresh objects on every liveAgentViews() recompute, which happens several times a second on a real host, so rows were remade under the mouse (no hover, press never completed). Headless tests are quiet and pass anyway. Always give Each a key (e.g. key={(o) => o.name}) for lists derived from views.
