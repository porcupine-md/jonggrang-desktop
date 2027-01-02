---
id: 01MB5YRDTYXG7NEKQ1YX44X5ME
kind: decision
title: Desktop is a Rex/herdr-style native app, not an attach copy; candi ctrl+b keys are an optional layer
about:
- docs/design/**
- app/src/shell/**
- app/src/ui/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a3
  task: design-desktop-v2
  branch: main
created: 2026-12-31T11:46:25Z
---

Shell = toolbar + menu bar + source-list sidebar (Inbox/Activity, Machines>Projects>Agents) + main tabs/splits + inspector; no hint bar (optional key-hint strip only). Platform shortcuts (Cmd macOS / Ctrl Linux) are primary, shown in menus/tooltips, remappable; ctrl+b prefix is off by default. Spec: docs/design/README.md §4-5, §5.9.
