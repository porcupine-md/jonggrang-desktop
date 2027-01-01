---
id: 01MB7F7Y7FWDZENHVPV1G96HH0
kind: convention
title: Host tab chips come from status.projectHostTabs, never store.tabs() directly
about:
- app/src/shell/**
links: []
supersedes: []
by:
  agent: a28
  task: t2
  branch: main
created: 2027-01-01T01:53:45Z
---

projectHostTabs(store) gives only the open project's workspace tabs in this session (none with no project open). TabStrip caps app+host chips with capChips/MAX_TAB_CHIPS and a '⋯ N' Menu (testID tab-overflow). HostTabs takes a `shown` id list; openHostTab(store, nav, tab) opens one from anywhere.
