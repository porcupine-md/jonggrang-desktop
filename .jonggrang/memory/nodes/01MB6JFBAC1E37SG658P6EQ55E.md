---
id: 01MB6JFBAC1E37SG658P6EQ55E
kind: fact
title: MockData.confirms holds confirms pending at connect; mock emit() keeps it in sync with host.confirm_* events
about:
- app/src/store/mock.ts
- app/src/store/mock-data/**
- app/src/screens/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a12
  task: confirms-seed
  branch: main
created: 2026-12-31T17:30:59Z
---

mockData() has none, so existing tests see no banner. demoData() has one (demo-c1 on w1:p7). The mock lists events_history in MOCK_TOOLS; drop it to simulate an older host.
