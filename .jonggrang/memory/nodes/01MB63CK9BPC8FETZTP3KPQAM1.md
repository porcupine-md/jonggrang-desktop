---
id: 01MB63CK9BPC8FETZTP3KPQAM1
kind: convention
title: Use agentStatus() and ConfirmDialog from src/ui; don't copy them into screens
about:
- app/src/screens/**
- app/src/ui/**
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a3
  task: dedupe-status-dialogs-2
  branch: main
created: 2026-12-31T13:07:20Z
---

agentStatus(host status string) → AgentStatus lives in src/ui/tokens.ts. ConfirmDialog/ConfirmSpec/DialogField live in src/ui/ConfirmDialog.tsx: spec {title, message?, confirmLabel, destructive?, fields?, run(values)}. Test IDs: the testID prop (default 'confirm-dialog') plus -title, -message, -error, -cancel, -confirm and -field-<id>. The board passes testID='board-dialog'.
