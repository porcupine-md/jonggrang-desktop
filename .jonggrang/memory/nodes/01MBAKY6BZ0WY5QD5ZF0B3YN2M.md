---
id: 01MBAKY6BZ0WY5QD5ZF0B3YN2M
kind: fact
title: 'Scroll trace + real-host scroll driver: jonggrang.scrollTrace storage key, design/stable/send-scroll/sendscroll.py'
about:
- scripts/e2e-real/**
- design/stable/send-scroll/**
- app/src/screens/agent/Transcript.tsx
links: []
supersedes: []
by:
  agent: a35
  task: send-scroll-jump-2
  branch: main
created: 2027-01-02T07:13:32Z
---

Storage key jonggrang.scrollTrace='1' logs `[jg-scroll] ms agent y= h= vh= n=` on each Conversation scroll event. Run with: SEND_SCROLL_SENDS=6 SEND_SCROLL_LONG=1 E2E_WORKERS='claude:haiku,pi' E2E_STORAGE='{"jonggrang.scrollTrace":"1"}' E2E_OUT=<dir> scripts/e2e-real/run.sh --wait --driver design/stable/send-scroll/sendscroll.py. Its report lists per-send frames off the end; results in design/stable/send-scroll/RESULTS.md.
