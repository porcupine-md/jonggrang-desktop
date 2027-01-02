---
id: 01MB8SNQ7KZA2HFSEESWFHKD7G
kind: convention
title: Drawer Conversation = task slice of the assignee's transcript (drawer/model.ts taskConversation)
about:
- app/src/screens/drawer/**
links: []
supersedes: []
by:
  agent: a35
  task: bb-board
  branch: main
created: 2027-01-01T14:15:16Z
---

From the first task_next whose output says 'Claimed task <id>' (or a '▶ resume <id>' prompt) to the task_done after the last claim, plus the wrap-up. found=false means the claim isn't in the scrollback, and the drawer shows the whole session with a note. User turns go through agent/model systemPrompt/stripPasted so the kickoff never renders raw <pasted_content>.
