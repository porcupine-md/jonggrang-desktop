---
id: 01MB8PM215MZHV7B9CPWPVMMZ3
kind: gotcha
title: native next_events on a push host returns push:N cursor tokens; pass back exactly what it returned
about:
- app/ext/jonggrang-native/src/lib.rs
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-052
  branch: main
created: 2027-01-01T13:21:56Z
---

feeds::next keeps one live events/subscribe feed while the caller passes back the cursor it was last given. A different real cursor starts a new feed from it. A push:N token for a feed that is gone (reconnect) starts from now with reset:true, so the store re-fetches.
