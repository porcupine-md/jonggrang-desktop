---
id: 01MBB494BFSYDWK44GZFEYP93C
kind: gotcha
title: 'Android app processes have no HOME/XDG_CONFIG_HOME: Bridge::open_default fails there'
about:
- app/ext/jonggrang-native/src/lib.rs
- bridge/src/bridge.rs
links: []
supersedes: []
by:
  agent: a35
  task: android-emulator-check
  branch: main
created: 2027-01-02T11:59:07Z
---

jonggrang-native open_bridge() falls back to nsh_core::data_dir() (filesDir/nsh/<app id>) on mobile, using <data>/jonggrang/tunnel + <data>/jonggrang-desktop. nsh_core::data_dir() is None off the engine thread, so call bridge() first from a module call, not inside on_rt work.
