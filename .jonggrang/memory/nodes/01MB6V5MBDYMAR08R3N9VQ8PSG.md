---
id: 01MB6V5MBDYMAR08R3N9VQ8PSG
kind: convention
title: v3 kit lives in src/ui/Kit.tsx beside v2 components; map status with v3Status(resolveAgentStatus(...))
about:
- app/src/ui/**
- app/src/screens/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a17
  task: v3-foundation
  branch: main
created: 2026-12-31T20:02:58Z
---

v3 primitives have distinct names (ActionButton not Button, CardSheet not BottomSheet, KeyCapsule not KeyBar, AgentRow/ProjectRow/SidebarGroup/SidebarRow not SidebarSection) so v2 screens keep working until their own v3 task. StatusIndicator takes a V3Status; never index the old glyph tables in v3 screens. Rows pass showIdle={false}: idle dims the row and draws nothing. Preview: src/ui/kit.entry.tsx.
