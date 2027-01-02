---
id: 01MB6Y4FK6JKRMZ5WG6ARMZJA5
kind: fact
title: v3 primary button = Kit ActionButton kind=primary; ui Button variant=primary now matches it
about:
- app/src/ui/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a19
  task: v3fix2-screens
  branch: main
created: 2026-12-31T20:54:46Z
---

Both use bg-tone-blue text-on-tone, radius 6 (V3_RADIUS.row) and an Inter medium label. A reviewer calling this 'light blue solid' was comparing it against the same #80A5FC mockup colour. Don't recolour it; check system-components.png.
