---
id: 01MB8AXYXNRZR5KJD68TAC1YE7
kind: convention
title: Trust-folder prompt = NeedsInput kind 'question' with title 'Trust this folder?'; keys may be space-separated pane_keys
about:
- app/src/store/agentModel.ts
- bridge/src/screen.rs
- app/src/screens/agent/**
- app/src/screens/inbox/**
links: []
supersedes: []
by:
  agent: a38
  task: v5-fix-agent
  branch: main
created: 2027-01-01T09:57:38Z
---

bridge screen.rs trust_dialog parses it (cursor list → keys 'enter' / 'down enter' from the ❯ row; numbered → digits). store isTrustPrompt() identifies it; views keep it even when a 0.50 host's state is not needs_input (hooks don't run before trust). store.approve splits keys on spaces. answerButtons shows the row number as hint for such keys.
