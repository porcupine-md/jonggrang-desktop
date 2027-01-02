---
id: 01MBAANJTW645434TAV3BN4RSN
kind: decision
title: Host-version features go through Remote caps version (host_version / version_at_least), not per-feature flags
about:
- bridge/src/terminal.rs
- bridge/src/remote.rs
links: []
supersedes: []
by:
  agent: a35
  task: sdk-054
  branch: main
created: 2027-01-02T04:31:32Z
---

Remote caps store the first ping/host_info version per connection. writes_utf8_exact (>=0.53.1) and names_panes (>=0.54.0) derive from it; Remote::pane_name_arg(name) returns the name only for 0.54+ hosts and pings only when a name is given. Add new version gates the same way.
