---
id: 01MB64YFK72NMDAW8JFDRXEV3S
kind: gotcha
title: 'Host operator stream is serial: events_wait must have its own stream (SdkTransport does this)'
about:
- bridge/src/transport.rs
- bridge/src/remote.rs
- bridge/src/events.rs
- app/src/store/**
links: []
supersedes: []
by:
  agent: a3
  task: real-host-e2e-2
  branch: main
created: 2026-12-31T13:34:35Z
---

jonggrang's operator server answers one stream's requests one at a time. A pending events_wait (up to 30 s) blocks every other call on the same stream. SdkTransport routes LONG_POLL_TOOLS (events_wait) to a second, lazily opened operator stream. Event cursors live in that server process's memory, so all long-polls must stay on that one stream. MockTransport cannot show this: check with `cargo run --example latency -- <machine>`.
