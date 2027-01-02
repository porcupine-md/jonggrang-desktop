---
id: 01MBB494BEZBXB29MDWVBKRA1Y
kind: gotcha
title: nsh component list prints its table on stderr
about:
- scripts/mobile-doctor.sh
links: []
supersedes: []
by:
  agent: a35
  task: android-emulator-check
  branch: main
created: 2027-01-02T11:59:07Z
---

Read it with 2>&1. Capture first, then grep, so pipefail + grep -q SIGPIPE can't fake 'not installed'.
