---
id: 01MB8YGXDJVSBFV8WJPB7DNM71
kind: fact
title: 'Soak baseline 2027-01-01: busy team ~1.06 calls/s, lag p95 ≤2 ms, RSS +0.38 MB/min (native, event-driven)'
about:
- app/src/store/**
- design/stable/ROBUSTNESS.md
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T15:40:02Z
---

Over 60 min with 2 busy haiku agents, every store/model cache count stayed flat (store.recent sits at its cap of 200), with no toasts, errors or rejections. RSS grew linearly while the 20-min idle control stayed flat, and a headless JS pump explains under 5% of the growth. Compare future soaks against design/stable/ROBUSTNESS.md.
