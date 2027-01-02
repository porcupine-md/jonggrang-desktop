---
id: 01MB6WRDA08J4CWCHM6EXQWKDX
kind: convention
title: Mobile tab roots that draw their own settings gear get ShellApi.openSettings; Mobile.tsx then omits its gear row
about:
- app/src/shell/Mobile.tsx
- app/src/screens/types.ts
- app/src/screens/machines/MachinesScreen.tsx
links: []
supersedes: []
by:
  agent: a18
  task: v3fix-machines
  branch: main
created: 2026-12-31T20:30:41Z
---

Mobile.tsx passes a rootShell with openSettings to index-0 routes; ownsSettings(route) (currently only view 'machines') suppresses the separate top-right gear row. The screen's gear keeps testID mobile-settings so shell tests stay valid. Add a view to ownsSettings if another root puts the gear beside its title.
