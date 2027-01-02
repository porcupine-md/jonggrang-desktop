---
id: 01MB8HM40R75PDVT8Y5CTP0YXQ
kind: decision
title: Always allow jonggrang tools = app answers jonggrang tool prompts with the don't-ask-again key (inbox/autoAllow.ts)
about:
- app/src/screens/inbox/**
- bridge/src/screen.rs
links: []
supersedes: []
by:
  agent: a35
  task: v6-approval-cards
  branch: main
created: 2027-01-01T11:54:35Z
---

No host allow rule (API_GAPS 49). It keys by projectName and polls 400 ms while on. It never answers Reading prompt… cards or non-jonggrang tools.
