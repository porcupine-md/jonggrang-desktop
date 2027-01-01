---
id: 01MB85JF6Q9T2V0STQHGZFX1CP
kind: convention
title: Use ui StatePill/Spinner/CheckStrip/KeyChip from src/ui; no local glyph pills
about:
- app/src/screens/**
- app/src/ui/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a35
  task: c1-icons-kit
  branch: main
created: 2027-01-01T08:23:58Z
---

Kit.tsx exports StatePill({state: PillState, label?}) (text only, tones from STATE_PILL_STYLE: needs-you amber, failed red, blocked violet, working blue, idle neutral, done green), Spinner({size, tone}), CheckStrip({steps: checkSteps({leases,gate,review,commit}), lastRun}) and KeyChip({keys, label}). testIDs: `${id}-${step}-icon` / `-spinner`, `${id}-last`, KeyChip `${id}-key`. Workspace.tsx still has its own StatePill; C3 should replace it.
