---
id: 01MB8G53GVW4470XPGNSCV6FH9
kind: convention
title: 'Trust all: store.trustWaiting()/trustAll(); TrustAllBanner lives in screens/agent/ApprovalCard.tsx'
about:
- app/src/screens/board/**
- app/src/screens/agent/**
- app/src/store/agentModel.ts
links: []
supersedes: []
by:
  agent: a40
  task: v6-needs-you
  branch: main
created: 2027-01-01T11:28:55Z
---

trustAll sends each agent its own dialog's trust key via trustKeys() (numbered '1' or cursor 'down enter') and returns {trusted, failed}. The board mounts TrustAllBanner; trust card labels are 'Trust this folder' / 'Exit'.
