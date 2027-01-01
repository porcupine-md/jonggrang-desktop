---
id: 01MB8PWWDZXPP0JKTY9JHZTZCK
kind: gotcha
title: 'Push sink: cursor only on the last item of an events page, never on every item'
about:
- bridge/src/stdio.rs
- bridge/src/transport.rs
- app/ext/jonggrang-native/src/lib.rs
links: []
supersedes: []
by:
  agent: a35
  task: sdk-052
  branch: main
created: 2027-01-01T13:26:45Z
---

Sinks::route (bridge/src/stdio.rs) mirrors the SDK's send_page: reset gets the cursor only if the page has no events; events get None except the last. EventFeed::Push keeps the previous cursor on None. Stamping every item lets native feeds::next (ZERO-timeout drain) resume past undelivered events.
