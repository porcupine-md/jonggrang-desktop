---
id: 01MB9530FW5QSYPG62KXTJBQ8X
kind: decision
title: 'App toasts: desktop stack lives inside the sidebar column; band at main top when no docked sidebar'
about:
- app/src/shell/Toasts.tsx
- app/src/shell/Desktop.tsx
- app/src/shell/Shell.tsx
links: []
supersedes: []
by:
  agent: a35
  task: bb-shell
  branch: main
created: 2027-01-01T17:34:46Z
---

createAppToasts (Toasts.tsx) owns state; AppToastStack placement 'sidebar' must be rendered in a relative parent inside the sidebar ResizablePanel (DesktopBody toastStack prop) so it follows the live width; AppToastBand (DesktopBody toastBand, tablet tree) is in-flow. Don't float toasts over the main pane: composer and approval cards sit at its bottom, headers at its top.
