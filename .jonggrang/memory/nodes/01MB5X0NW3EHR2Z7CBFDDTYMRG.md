---
id: 01MB5X0NW3EHR2Z7CBFDDTYMRG
kind: gotcha
title: 'quality-gate.sh Stop hook: exempt dirs and stderr output'
about:
- hooks/claude/quality-gate.sh
links: []
supersedes: []
by:
  agent: a7
  task: quality-gate-docs
  branch: main
created: 2026-12-31T11:15:58Z
---

hooks/claude/quality-gate.sh Check 1 exempts untracked .md under top-level docs/, app/, bridge/, spikes/ (plus .jonggrang/.claude/.opencode). Violation text goes to stderr because Claude Code only surfaces stderr for exit 2 hooks. New dirs producing .md need adding to the grep -vE pattern.
