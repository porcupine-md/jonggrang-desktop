---
id: 01MB8HZXX691MTHDV6RWQB04TS
kind: gotcha
title: GoToAnything's search field is uncontrolled (defaultQuery); don't pass query back
about:
- app/src/screens/overlays/GoToAnything.tsx
- app/src/screens/overlays/entries.ts
links: []
supersedes: []
by:
  agent: a39
  task: v6-palette-diff
  branch: main
created: 2027-01-01T12:01:02Z
---

Echoing query={query()} sent a prop to the host on every keystroke. Matching uses a WeakMap index of lowercase text per entry snapshot, and the 1 s refresh skips while the user typed in the last second.
