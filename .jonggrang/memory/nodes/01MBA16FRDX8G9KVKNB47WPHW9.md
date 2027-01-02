---
id: 01MBA16FRDX8G9KVKNB47WPHW9
kind: fact
title: 'Light-mode screenshots: open colorScheme is overridden; call setColorScheme in the app'
about:
- app/src/**/*.entry.tsx
- design/stable/**
links: []
supersedes: []
by:
  agent: a35
  task: md-tables
  branch: main
created: 2027-01-02T01:46:00Z
---

open(entry,{colorScheme:'light'}) still drew dark for md.entry (nsh.json appearance dark). md.entry.tsx has a hidden scheme-toggle button calling setColorScheme; press it before app.screenshot under `GDK_BACKEND=x11 xvfb-run -a nsh test <file> --target linux` (a throwaway test under app/target works, opening ../../src/... entry).
