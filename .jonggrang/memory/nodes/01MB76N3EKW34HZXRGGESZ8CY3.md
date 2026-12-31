---
id: 01MB76N3EKW34HZXRGGESZ8CY3
kind: fact
title: 'nsh package linux outputs: app/.nsh/out/Jonggrang/, Jonggrang.tar.gz, jonggrang_<version>_amd64.deb'
about:
- .github/**
links: []
supersedes: []
by:
  agent: a23
  task: ci-release
  branch: main
created: 2026-12-31T23:23:39Z
---

The output is relative to app/ (default -o .nsh/out), which .gitignore's `.nsh/` rule already covers. setup-nsh components: linux-linker for linux, macos-linker for macos.
