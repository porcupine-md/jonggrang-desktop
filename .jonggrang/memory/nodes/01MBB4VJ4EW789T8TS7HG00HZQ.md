---
id: 01MBB4VJ4EW789T8TS7HG00HZQ
kind: convention
title: Pairing errors go through friendlyPairError(raw) in Pairing.tsx
about:
- app/src/screens/machines/Pairing.tsx
links: []
supersedes: []
by:
  agent: a35
  task: mobile-header-band
  branch: main
created: 2027-01-02T12:09:11Z
---

The error signal keeps the raw text. The UI shows friendlyPairError(raw).text (id pair-error) and the raw text as a faint pair-error-detail line only when it was rewritten. Add new SDK error patterns there (the pair_uri.rs and device.rs wordings in jonggrang-sdk).
