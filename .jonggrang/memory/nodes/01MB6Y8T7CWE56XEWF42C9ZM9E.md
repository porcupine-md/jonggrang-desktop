---
id: 01MB6Y8T7CWE56XEWF42C9ZM9E
kind: convention
title: 'Soft wrap rows hang under the line''s gutter: use wrapRows (segs + hang), not bare wrapSegments'
about:
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a17
  task: v3fix2-terminal
  branch: main
created: 2026-12-31T20:57:08Z
---

Continuation rows are drawn after `hang` spaces (line number with |/±, a bullet like ⏺ or ⎿, or leading blanks, at most wrap/2). The renderer adds the hang to the cursor column on continuation rows. Desktop AgentView passes softWrap={paneDisplay.wrap()} (default true). allowWrap (Terminal's own wrap) is no longer used by any screen.
