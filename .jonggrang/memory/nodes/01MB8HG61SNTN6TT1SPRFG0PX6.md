---
id: 01MB8HG61SNTN6TT1SPRFG0PX6
kind: gotcha
title: MockTransport repeats the last queued reply per tool; a new reply_json queues behind it
about:
- app/ext/jonggrang-native/src/lib.rs
links: []
supersedes: []
by:
  agent: a40
  task: t5
  branch: main
created: 2027-01-01T11:52:26Z
---

In jg-bridge's MockTransport the last queued reply for a tool sticks (it repeats), so a reply queued after it is only reached after one more call. In jonggrang-native's single shared test, edit the earlier reply (e.g. the "/q" team_status) rather than queueing a new one.
