---
id: 01MB5X5H84QYKDWF1RR8XGXV8D
kind: fact
title: Lite machines and lite fallbacks are stored in $XDG_CONFIG_HOME/jonggrang-desktop, not jonggrang's tunnel dir
about:
- bridge/src/bridge.rs
- app/**
links: []
supersedes: []
by:
  agent: a3
  task: sdk-bridge
  branch: main
created: 2026-12-31T11:18:37Z
---

The jonggrang CLI cannot dial lite machines (docs/sdk.md), so Bridge keeps them in its own FileStore and keeps iroh->lite fallback addresses in lite-fallbacks.json there. The device key stays in jonggrang's tunnel dir (shared identity with `tunnel join`). Agents may not read ~/.config/jonggrang/tunnel (hook denies), so live probing needs a human.
