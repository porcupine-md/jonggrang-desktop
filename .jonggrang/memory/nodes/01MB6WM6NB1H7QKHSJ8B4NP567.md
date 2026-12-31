---
id: 01MB6WM6NB1H7QKHSJ8B4NP567
kind: gotcha
title: nsh Sheet/CardSheet testID never 'shows' in nsh test; wait for a testID inside the sheet body
about:
- app/src/**/*.test.tsx
- app/src/ui/Kit.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-files
  branch: main
created: 2026-12-31T20:28:24Z
---

app.waitFor('id:commit-sheet') timed out though the sheet content was on screen; wait on an inner view (commit-box). An open sheet covers the screen: close it with app.keyboard.press('escape') before pressing anything behind it. A CardSheet whose body is a flex-1 Scroll needs detents (e.g. [{fraction:0.6},'large'] as any) or the body has zero height.
