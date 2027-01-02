---
id: 01MB6GW97AG8FTME1W8S95RVH5
kind: fact
title: Lite fallback addrs now live in Machine.lite (machines.json); lite-fallbacks.json is migrated once on Bridge::open
about:
- bridge/src/bridge.rs
- bridge/src/conn.rs
links: []
supersedes:
- 01MB5X5H84QYKDWF1RR8XGXV8D
by:
  agent: a12
  task: sdk-0-48-bridge
  branch: main
created: 2026-12-31T17:03:05Z
---

The SDK itself falls back to Machine.lite when iroh is unreachable; SdkConnector no longer has lite_fallback. Lite-only machines stay in the app dir.
