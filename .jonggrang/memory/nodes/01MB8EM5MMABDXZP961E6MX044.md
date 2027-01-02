---
id: 01MB8EM5MMABDXZP961E6MX044
kind: convention
title: Slash commands are tool items named `/cmd` (target = args, ok=true) on both transcript paths
about:
- app/src/store/agentModel.ts
- app/src/screens/agent/**
- bridge/src/screen.rs
links: []
supersedes: []
by:
  agent: a35
  task: model-picker-sync
  branch: main
created: 2027-01-01T11:02:11Z
---

agentModel.transcriptItemsOf turns Claude's <command-name>/<local-command-stdout|stderr> (0.50 host sends them as kind 'system') into {type:'tool', name:'/model', target:'opus', output, ok}; bridge screen.rs does the same for `❯ /model opus` + `⎿ …`. ok is never null so pendingToolTarget never mistakes one for a permission target. model.ts isCommandTool/Shown kind 'command' draws them.
