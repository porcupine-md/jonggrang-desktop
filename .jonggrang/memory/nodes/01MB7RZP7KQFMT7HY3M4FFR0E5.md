---
id: 01MB7RZP7KQFMT7HY3M4FFR0E5
kind: gotcha
title: 'First-run agent logins are always ''unknown'': no login API and no remote --version'
about:
- app/src/screens/firstrun/**
links: []
supersedes: []
by:
  agent: a31
  task: v4-first-run
  branch: main
created: 2027-01-01T04:44:00Z
---

checklist() treats unknown as ok, with the login command as a hint. When a host API reports logins, feed HarnessLogin states (ok/logged_out/missing) into CheckInput.logins: partialFailures and 'Continue without <harness>' already handle them.
