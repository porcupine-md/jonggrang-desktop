---
id: 01MB75MDMGK516BBE8WWRF8TQ8
kind: decision
title: ssh/local machines live in <app dir>/stdio-machines.json as SDK Machine with transport ssh|local
about:
- bridge/src/bridge.rs
- bridge/tests/**
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a24
  task: stdio-transport
  branch: main
created: 2026-12-31T23:05:48Z
---

ssh: id `ssh:<target>`, ticket = target. local: id `local`. machines() also lists a built-in 'This computer' (store: builtin) when a local jonggrang is found and none is saved; rename saves it, forget refuses it. Use Bridge::connector_for (not connector) for any kind. Tests that expect an empty machine list must call with_jonggrang_path(Some(nonexistent)) or the dev box's jonggrang shows up.
