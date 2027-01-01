---
id: 01MB8KNNR9GXFZSTDVYQQZR8H5
kind: gotcha
title: AppToasts hides needs-you toasts when the active tab shows the Inbox (or Board + that agent's trust banner)
about:
- app/src/shell/Toasts.tsx
- app/src/shell/*.test.tsx
links: []
supersedes: []
by:
  agent: a40
  task: v6-inbox-polish
  branch: main
created: 2027-01-01T12:30:24Z
---

Shell passes shown=nav.activeTab().items (desktop/tablet only). A desktop test that expects a needs-you toast must be on another view (e.g. Board without a trust prompt). TOAST_MAX is 2; the stack's top is TOAST_TOP=112.
