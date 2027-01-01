---
id: 01MB88YTW1Q5DFS7NT2ZC5HMDZ
kind: convention
title: 'First-run screen tests: src/screens/firstrun (testApp.tsx + 050/049 entries); model cases stay in machines/'
about:
- app/src/screens/firstrun/**
links: []
supersedes: []
by:
  agent: a35
  task: t3
  branch: main
created: 2027-01-01T09:23:09Z
---

mountFirstRun(backend) in firstrun/testApp.tsx mounts FirstRun on 'this computer' (localFound=true, so it connects at once) with a hook-pi-out that flips harness_status. A 0.50 mock is new MockBackend(mockData()) with tools += MOCK_TOOLS_050 (host_info then reports version 0.50.0 and path /usr/local/bin/jonggrang).
