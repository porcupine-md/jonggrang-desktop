---
id: 01MB63G7B4S657KYK6YSMTXRD6
kind: gotcha
title: agentStatus() maps empty/missing status to "unknown"; machines agentStatusOf maps it to "idle"
about:
- app/src/screens/**
- app/src/ui/tokens.ts
links: []
supersedes: []
by:
  agent: a3
  task: dedupe-status-rest
  branch: main
created: 2026-12-31T13:09:19Z
---

Don't replace machines/model.ts agentStatusOf with plain agentStatus: on the machine page an agent with no status shows idle. agentStatusOf wraps the shared src/ui agentStatus for that one case. All other screens import agentStatus from src/ui; don't add local copies.
