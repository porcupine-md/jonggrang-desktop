---
id: 01MB6V5MBFYF2XKQABXGKH6FHF
kind: gotcha
title: Inter is registered by src/ui/fonts.ts (imported from src/ui/index.ts); test entries must import it too
about:
- app/src/**/*.entry.tsx
- app/src/ui/**
- app/assets/fonts/**
links: []
supersedes: []
by:
  agent: a17
  task: v3-foundation
  branch: main
created: 2026-12-31T20:02:58Z
---

font-sans is Inter. An entry that does not import src/ui (index) or ./fonts falls back to another font. gallery.entry.tsx and kit.entry.tsx import './fonts'. Text inside a pressable is joined without spaces by app.texts(), so assert with toContain.
