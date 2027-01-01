---
id: 01MB85BYFQEZN1E38HVKZ8804G
kind: fact
title: 'v5 gaps: composer, transcript cards, sidebar activity and missing Lucide icons stand out most'
about:
- app/src/ui/**
- app/src/screens/**
- app/src/shell/**
- design/**
links: []
supersedes: []
by:
  agent: a36
  task: fidelity-audit
  branch: main
created: 2027-01-01T08:20:25Z
---

design/v5-GAPS.md ranks them. Most screens use text glyphs (✓ ✖ ◌ ⚠ ▣ ✉ ✎ ⋯ ✕) where mockups use line icons; ui/Icons.tsx lacks ~30 icons (list in §13). Chunk C1 (icons + shared StatePill/CheckStrip/Spinner in ui/) should land before the other chunks.
