---
id: 01MBARV2P3KBN52MX8JRXQFVBE
kind: convention
title: 'Release: tag must be v + app/nsh.json version; macOS ships .dmg only'
about:
- .github/workflows/build.yml
- app/nsh.json
- README.md
links: []
supersedes: []
by:
  agent: a35
  task: release-030
  branch: main
created: 2027-01-02T08:39:12Z
---

build.yml's release job fails when github.ref_name != v$(jq -r .version app/nsh.json). macOS publishes only dist/*.dmg (the notarize.zip in RUNNER_TEMP is temporary). Crate versions (jonggrang-native, bridge, nsh.lock) do not mirror the app version.
