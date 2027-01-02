---
id: 01MB76N3EJVAFPV8N3N9020RHZ
kind: gotcha
title: nsh package --format appimage needs `icon` in app/nsh.json; the app has none yet
about:
- .github/**
- app/nsh.json
links: []
supersedes: []
by:
  agent: a23
  task: ci-release
  branch: main
created: 2026-12-31T23:23:39Z
---

Without it the command fails after building the runner ("an AppImage needs an icon"). CI skips the AppImage with a warning until the icon exists. Each nsh package run rebuilds the Linux release runner (about 11 minutes cold), even right after another format.
