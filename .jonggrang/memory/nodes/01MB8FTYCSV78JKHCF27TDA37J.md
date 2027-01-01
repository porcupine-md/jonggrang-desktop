---
id: 01MB8FTYCSV78JKHCF27TDA37J
kind: gotcha
title: 'Use the events log for real agent state: the app hides agent_prompt refusals and missed prompts'
about:
- design/previews/**
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a41
  task: dogfood-ux
  branch: main
created: 2027-01-01T11:23:22Z
---

jonggrang events --root <project> --since N | grep operator.call shows each app call with ok/error. The app hid agent_prompt 'not ready (blocked)'. Prompts stacked after parallel tool calls leave the host state at 'working'.
