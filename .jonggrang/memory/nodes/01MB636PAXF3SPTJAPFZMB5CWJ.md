---
id: 01MB636PAXF3SPTJAPFZMB5CWJ
kind: decision
title: Activity feed is created by Shell at start; Sidebar's Activity dot = feed.unseen() > 0 && not selected
about:
- app/src/screens/activity/**
- app/src/shell/**
- app/src/screens/index.ts
links: []
supersedes: []
by:
  agent: a3
  task: activity-events-hook-2
  branch: main
created: 2026-12-31T13:04:07Z
---

Shell calls activityFeed(store) once so the feed covers everything since connect. Live items bump feed.unseen. ActivityScreen marks them seen in an effect on feed.items() whenever it is mounted. ActivityScreen is now exported from screens/index.ts (the placeholder in screens/inbox was removed), so import it from ../screens.
