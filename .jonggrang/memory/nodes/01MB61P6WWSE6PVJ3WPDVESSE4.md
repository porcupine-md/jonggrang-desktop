---
id: 01MB61P6WWSE6PVJ3WPDVESSE4
kind: decision
title: JG_MOCK=1 uses MockBackend.demo() (mock-data/demo.ts + live clock); tests keep new MockBackend() over mockData()
about:
- app/src/store/mock.ts
- app/src/store/mock-data/**
- app/src/store/index.ts
links: []
supersedes: []
by:
  agent: a3
  task: mock-realistic
  branch: main
created: 2026-12-31T12:37:38Z
---

Many screen tests assert on mockData() exactly (3 agents, api-auth the only approval, inbox calm states). Put showcase data in mock-data/demo.ts, not in mockData(). Demo-only behaviour (diffs, files, memory, report, y/esc prompts, per-project boards) turns on when data.extras is set.
