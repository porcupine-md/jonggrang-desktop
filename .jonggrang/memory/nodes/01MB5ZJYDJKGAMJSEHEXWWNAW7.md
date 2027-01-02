---
id: 01MB5ZJYDJKGAMJSEHEXWWNAW7
kind: decision
title: 'Pairing has no QR scanner: mobile pastes the jonggrang://pair link like desktop'
about:
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a4
  task: screen-machines-v2
  branch: main
created: 2026-12-31T12:00:54Z
---

NSH has no camera/QR widget. Pairing.tsx accepts a pasted pair URI (isPairUri in model.ts), a ticket+8-char code, or a lite address. Add QR when NSH ships a scanner.
