---
id: 01MB7629BVJVNE97VC9Y0HEK7Z
kind: decision
title: 'Stdio machine sessions: unset = host default; the connector re-reads the command each dial'
about:
- bridge/src/bridge.rs
- bridge/src/conn.rs
- bridge/src/stdio.rs
- app/ext/jonggrang-native/src/lib.rs
links: []
supersedes: []
by:
  agent: a25
  task: ssh-session
  branch: main
created: 2026-12-31T23:13:22Z
---

stdio-machines.json entries are SDK Machine + optional `session` (flattened StdioEntry). The bridge never guesses a session (an operator machine isn't tied to a project). Bridge::connector_for returns a SavedStdioConnector that rebuilds the StdioCommand from the store on every dial, so Connection::reconnect after set_machine_session uses the new session. Connection::machine() (set by Bridge::connection) tells set_machine_session whether the live connection is for that machine.
