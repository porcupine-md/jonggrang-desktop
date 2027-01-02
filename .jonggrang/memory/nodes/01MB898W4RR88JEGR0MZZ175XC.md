---
id: 01MB898W4RR88JEGR0MZZ175XC
kind: convention
title: Board view (kanban|list) is per project in Storage key jonggrang.boardView; tests preset it via open storage
about:
- app/src/screens/board/**
- app/src/settings/**
links: []
supersedes: []
by:
  agent: a35
  task: board-list-mode
  branch: main
created: 2027-01-01T09:28:38Z
---

settings/boardView.ts holds a JSON map {project: 'kanban'|'list'}. Tests open the list directly with storage: {'jonggrang.boardView': '{"app":"list"}'} (the mock project is 'app') and read app.storage() to check persistence.
