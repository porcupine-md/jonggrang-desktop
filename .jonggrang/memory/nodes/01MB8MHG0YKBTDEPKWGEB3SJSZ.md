---
id: 01MB8MHG0YKBTDEPKWGEB3SJSZ
kind: convention
title: Views that explain a candi-confirm refusal pass {refusalShown:true} to paneSend/paneKeys; paneClose never toasts one
about:
- app/src/store/store.ts
- app/src/screens/panes/controller.ts
links: []
supersedes: []
by:
  agent: a40
  task: terminal-polish
  branch: main
created: 2027-01-01T12:45:35Z
---

act(name, fn, explained) skips lastError, so no toast, for errors the view shows itself. isConfirmRefusal (exported from store.ts) matches confirm_nobody/timeout/denied by code or by the host's words. The panes controller routes typing and paste through serial() with SHOWN. The composer does not pass it, so its refusals still toast.
