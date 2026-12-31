---
id: 01MB5ZHQENX5ZRGATJZEARCCTF
kind: fact
title: 'NSH has no camera/QR scanner widget: mobile pairing pastes the jonggrang://pair link'
about:
- app/src/screens/machines/**
- docs/design/**
links: []
supersedes: []
by:
  agent: a7
  task: screen-machines-v2
  branch: main
created: 2026-12-31T12:00:14Z
---

Pairing.tsx offers Link / Ticket + code / Lite address on every layout; store.inspectUri shows the offer (name, host id, expired) as the link is typed.
