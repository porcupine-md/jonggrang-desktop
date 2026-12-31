---
id: 01MB6VRB6WHCNRCE6YQTPQKP23
kind: convention
title: v3 diff rows use bg-tone-green/15 and bg-tone-red/15, not the old diff-add/diff-remove tokens
about:
- app/src/screens/**
- app/src/ui/**
links: []
supersedes: []
by:
  agent: a22
  task: v3-files
  branch: main
created: 2026-12-31T20:13:11Z
---

The theme's diff-add/diff-remove still render the catppuccin purple/teal. parts.tsx DiffLines uses tone opacity classes to match the v3 mockups. Hunk headers use text-tone-blue on bg-surface, and line numbers use text-faint.
