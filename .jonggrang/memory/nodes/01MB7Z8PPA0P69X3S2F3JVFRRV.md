---
id: 01MB7Z8PPA0P69X3S2F3JVFRRV
kind: convention
title: Never give two modules in one folder names that differ only in case (Kanban.tsx vs kanban.ts)
about:
- app/src/**
- scripts/**
- .github/workflows/build.yml
links: []
supersedes: []
by:
  agent: a34
  task: ci-mac-casing
  branch: main
created: 2027-01-01T06:33:47Z
---

macOS/Windows resolve `./Kanban` to kanban.ts and the build breaks, while Linux passes. The board model now lives in screens/board/kanbanModel.ts (was kanban.ts). scripts/check-path-casing.sh (run first in both CI jobs) flags tracked paths or extension-less TS/JS module paths that collide case-insensitively; run it locally after adding or renaming files. A plain `git ls-files | tr A-Z a-z | uniq -d` misses .ts vs .tsx collisions.
