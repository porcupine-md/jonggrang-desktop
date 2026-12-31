---
id: 01MB5ZGB0J6Z0VCCY6H43CNH4D
kind: gotcha
title: NSH Sheet detents take {fraction}/"medium"/"large", not numbers; ui Sheet's number[] prop is passed through as-is
about:
- app/src/ui/Overlays.tsx
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a4
  task: screen-board-v2
  branch: main
created: 2026-12-31T11:59:28Z
---

BottomSheet detents={[0.6,1]} warns and the sheet never shows. Pass detents={[{fraction:0.6},"large"] as any} until src/ui Sheet's prop type is fixed.
