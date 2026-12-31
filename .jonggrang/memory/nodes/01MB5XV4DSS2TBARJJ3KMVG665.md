---
id: 01MB5XV4DSS2TBARJJ3KMVG665
kind: convention
title: 'Root docs: AGENTS.md is the single source of agent conventions; CLAUDE.md only points to it'
about:
- AGENTS.md
- CLAUDE.md
- README.md
links: []
supersedes: []
by:
  agent: a3
  task: root-docs
  branch: main
created: 2026-12-31T11:30:25Z
---

CLAUDE.md is intentionally short (points to AGENTS.md + `jonggrang skill`). Put new conventions (NSH style, tokens, bridge rules, gate commands) in AGENTS.md, not CLAUDE.md. README pairing section uses bridge/examples/probe until the app has a pairing UI; update it when the machines screen lands.
