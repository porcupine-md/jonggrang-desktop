---
id: 01MB6Y4FK5JW11RC3CTSXE78CN
kind: decision
title: Agent row ages are drawn as their own non-shrinking label; activity goes through shortActivity()
about:
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a19
  task: v3fix2-screens
  branch: main
created: 2026-12-31T20:54:46Z
---

screens/machines/rows.ts shortActivity() turns raw terminal or status lines into the mockup's short verbs and caps them at 48 chars. parts.tsx AgentLineRow draws activity (shrink, truncate) and '· age' (shrink-0) separately: a single truncated string used to cut off ' · 4m'. agentLines() returns rows sorted by sortLines (needs-you, working, failed, done, idle; stable).
