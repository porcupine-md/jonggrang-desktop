---
id: 01MB6J4TGNP461ZEM9M0VCTA75
kind: convention
title: PairHandle.done rejects Error('cancelled') after cancel() but is pre-marked handled; use isPairCancelled(e)
about:
- app/src/store/**
- app/src/screens/machines/**
links: []
supersedes: []
by:
  agent: a16
  task: store-delta-fixes-2
  branch: main
created: 2026-12-31T17:25:14Z
---

An un-awaited cancelled pairing is never an unhandled rejection; awaiting callers should treat isPairCancelled as a quiet outcome. onStep is not called after cancel(). Wrap any derived promise of done in handled() from store/promise.ts.
