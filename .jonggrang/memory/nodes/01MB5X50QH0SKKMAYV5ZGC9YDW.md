---
id: 01MB5X50QH0SKKMAYV5ZGC9YDW
kind: decision
title: npm-era jonggrang scaffolding removed; harness comes from ~/.config/jonggrang/harness
about:
- .jonggrang/**
- .claude/**
- hooks/**
- CLAUDE.md
links: []
supersedes: []
by:
  agent: a7
  task: cleanup-legacy
  branch: main
created: 2026-12-31T11:18:20Z
---

hooks/, .claude/, .codex/, .opencode/, .jonggrang/skills|lib|.output|.ephemeral, jonggrang.json, jonggrang-tasks.json, progress.txt were deleted. Don't recreate them: jonggrang 0.47 injects hooks/skills/settings via `claude --settings`. Live board state (.jonggrang/memory, state.db*, runtime.json, plan.yaml) is kept.
