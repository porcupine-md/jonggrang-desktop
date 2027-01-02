---
id: 01MB5ZGF5A8FR363ES4SHWQS1B
kind: gotcha
title: 'Never import a *.entry.tsx from a test: it calls mount() at import. Put shared fixtures in a plain .ts'
about:
- app/**/*.test.tsx
- app/**/*.entry.tsx
links: []
supersedes: []
by:
  agent: a5
  task: screen-files-v2
  branch: main
created: 2026-12-31T11:59:33Z
---

files.test.tsx imports WORKING_DIFF from src/screens/files/fixtures.ts. files.entry.tsx is only opened with open().
