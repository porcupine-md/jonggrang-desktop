---
id: 01MBAB41M50QFS6BQJ5AG84RER
kind: fact
title: e2e-real F15 checks 0.54 pane names; F1 logs the host claude logged_in_source
about:
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-054
  branch: main
created: 2027-01-02T04:39:26Z
---

On 0.54, pane_list always has a 'name' key (null when unnamed). F15 fails if the app's new shell is not 'shell N'. On 0.53 the key is missing and the check is skipped. F1's detail names harness_status' source, and the 02-first-run shot shows the row.
