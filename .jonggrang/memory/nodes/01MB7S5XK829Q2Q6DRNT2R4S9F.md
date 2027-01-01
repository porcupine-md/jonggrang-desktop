---
id: 01MB7S5XK829Q2Q6DRNT2R4S9F
kind: convention
title: 'Needs-input and Conversation fallbacks: native detectNeedsInput(screen, harness) / parseTranscript(scrollback, harness)'
about:
- app/src/**
- app/ext/jonggrang-native/**
- bridge/src/screen.rs
links: []
supersedes: []
by:
  agent: a30
  task: sdk-049
  branch: main
created: 2027-01-01T04:47:24Z
---

Both are pure (no host call) and return JSON. Feed detectNeedsInput paneRead(pane, null, true) after pane.output goes quiet, and answer with paneKeys(pane, [option.key]); Stop is paneKeys ['esc']. It returns null while the agent is working. Item JSON is tagged by `type` (user|assistant|tool|activity|status|raw).
