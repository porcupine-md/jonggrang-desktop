---
id: 01MB8BW0KDXKJEHKYV9YNE7EYJ
kind: convention
title: 'store.refreshStale(): the open project''s team_status keeps failing; Desktop shows StaleBanner over greyed content'
about:
- app/src/store/store.ts
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a35
  task: v5-keys-stale
  branch: main
created: 2027-01-01T10:14:03Z
---

Set after staleAfterFailures (3) failures in a row or staleAfterMs (15 s); the store re-reads team_status every staleRetryMs (5 s) while failing and clears it on the next success; retryRefresh() is the banner's Retry. Only refreshTeam (the open project) feeds it; teamStatusOf reads of background projects stay quiet (backgroundError). Tests: mock.failures.teamStatus; shell.entry hooks hook-team-fail / hook-team-ok.
