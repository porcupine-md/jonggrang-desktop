---
id: 01MB8ZNJ5MAGXQGYW46HD7MJ5P
kind: convention
title: run.sh --robust runs a frozen copy of HEAD (~/.cache/jg-e2e/frozen), not the working tree
about:
- scripts/e2e-real/**
- design/stable/soak/**
links: []
supersedes: []
by:
  agent: a35
  task: stable-soak-harness
  branch: main
created: 2027-01-01T16:00:03Z
---

It runs `git archive HEAD app bridge`, re-extracted only when HEAD changes, with target/ kept for incremental builds. Uncommitted app changes are NOT tested: commit first, or set E2E_APP_DIR. --frozen does the same for the normal flows.
