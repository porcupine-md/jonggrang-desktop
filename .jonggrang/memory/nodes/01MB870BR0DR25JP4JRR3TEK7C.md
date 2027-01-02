---
id: 01MB870BR0DR25JP4JRR3TEK7C
kind: convention
title: 'New operator tools beyond the 0.49 tools/list fixture: PROJECT_TOOLS is checked against jonggrang_sdk::api::TOOLS'
about:
- bridge/src/remote.rs
- bridge/tests/**
links: []
supersedes: []
by:
  agent: a36
  task: sdk-050
  branch: main
created: 2027-01-01T08:49:02Z
---

tests/project_scope.rs adds every SDK ToolInfo whose args include project and whose name is not in tools_list_049.json. When bumping the SDK, add new project-scoped tools to PROJECT_TOOLS or that test fails. fake_operator.py takes a `v050` word to act as a 0.50 host.
