---
id: 01MB8GZ43NSXX92HSWJD1EWP3M
kind: convention
title: 'Team-not-running errors: isTeamNotRunning in ui/errors.ts; store.lastRetry drives a toast Retry'
about:
- app/src/ui/errors.ts
- app/src/shell/Toasts.tsx
- app/src/store/store.ts
links: []
supersedes: []
by:
  agent: a41
  task: v6-session-scope
  branch: main
created: 2027-01-01T11:43:07Z
---

errorText maps 'candi is not running', 'not running in a candi session' and 'has no pane (gone or not started)' to "This agent's team isn't running. Start it on the host, then retry." act() sets store.lastRetry; ErrorToasts shows Retry only for these errors.
