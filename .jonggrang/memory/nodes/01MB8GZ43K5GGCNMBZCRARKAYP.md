---
id: 01MB8GZ43K5GGCNMBZCRARKAYP
kind: decision
title: 'Session-follow is transient: followMachineSession, never setMachineSession'
about:
- bridge/src/bridge.rs
- app/src/store/store.ts
- app/src/store/mock.ts
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a41
  task: v6-session-scope
  branch: main
created: 2027-01-01T11:43:07Z
---

Bridge::follow_session keeps an in-memory per-machine session override; it is cleared by Bridge::connection (a new connect) and by set_machine_session. Only the Machine page's explicit choice saves a session to stdio-machines.json. The store's switchSession (auto and banner) uses backend.followMachineSession; MockBackend records it as 'followMachineSession'.
