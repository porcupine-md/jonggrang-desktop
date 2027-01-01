---
id: 01MB8RB3BJM2FQ6C63JFRQB0DE
kind: decision
title: Connection-lost errors never toast from background work; 'closed by this client' never toasts
about:
- app/src/store/store.ts
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T13:52:00Z
---

store fail(e, user): isSelfClosed always -> backgroundError; isConnectionLost (SDK Closed/Unreachable/HostStopped/ModeChanged texts, native 'offline: ', 'not online (', 'not connected') -> backgroundError unless from act (user=true). The reconnect banner covers it.
