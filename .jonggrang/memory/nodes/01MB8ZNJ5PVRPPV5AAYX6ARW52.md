---
id: 01MB8ZNJ5PVRPPV5AAYX6ARW52
kind: decision
title: 'Robust RSS verdict: slope after warm-up as %/h; FAIL >20, WARN >2, judged only with 15+ min of samples'
about:
- scripts/e2e-real/robust.py
- scripts/e2e-real/README.txt
links: []
supersedes: []
by:
  agent: a35
  task: stable-soak-harness
  branch: main
created: 2027-01-01T16:00:03Z
---

A 5-min run showed +38%/h from allocator noise (a ±4 MB step). Shorter runs therefore report RSS as INFO, and a real soak needs --minutes ≥ 30 (10-min warm-up). The known native growth (~0.38 MB/min busy) comes out as WARN. Env ROBUST_RSS_FAIL_PCT_H / ROBUST_RSS_WARN_PCT_H / ROBUST_RECOVERY_S / ROBUST_SLEEP_S tune it.
