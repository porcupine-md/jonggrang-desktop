---
id: 01MB8YGXDH69E8ZYPKXD3KDDM3
kind: fact
title: Under nsh run on Linux the app process is target/debug/nsh-app-jonggrang-native-linux-host
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T15:40:02Z
---

Its parent is `nsh run`, and its child is `jonggrang mcp --operator`. Sample RSS/smaps from that process: the dev server `nsh run` itself holds about 186 MB and stays flat. A frozen copy (git archive <rev> app bridge into ~/.cache, not /tmp, which is a near-full tmpfs) builds its own debug host in about 2 min and cannot be reloaded by other agents' edits.
