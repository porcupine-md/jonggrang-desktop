---
id: 01MB8RXA9HF2R2CC5MHRGHT5KN
kind: decision
title: 'Stop is optimistic: view.stopping, then idle once the interrupt shows, until the host state changes'
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/Composer.tsx
- app/src/screens/overlays/entries.ts
links: []
supersedes: []
by:
  agent: a39
  task: stable-fix-2
  branch: main
created: 2027-01-01T14:01:57Z
---

agentModel.stopAgent marks the agent with stopKeyOf(host state). The pane screen (read each tick) or transcript showing INTERRUPT_RE, or two spinner-less screens for claude/codex, flips it to idle (busy false) although team_status still says working. The next host state change drops the mark; no sign within STOP_GIVE_UP_MS brings Stop back. Use store.stopAgent for every Stop, not agentInterrupt.
