---
id: 01MBAKY6BXE2YTRNWCAJ8H35AA
kind: gotcha
title: Follow a Scroll's end with reveal() in the same turn, not scrollToEnd from onLayout (one frame late)
about:
- app/src/screens/agent/Transcript.tsx
- app/src/screens/**
links: []
supersedes: []
by:
  agent: a35
  task: send-scroll-jump-2
  branch: main
created: 2027-01-02T07:13:32Z
---

On the real host, onLayout → scrollToEnd runs after the native layout and paint, so new content is drawn below the viewport for about 50 ms first (70–633 pt in traces). ViewRef.reveal({vertical:'end', animated:false}) on an end marker after the bottom padding, called in the same turn as the rows change, applies once this turn's changes are laid out: no lagging frame. Keep onLayout of the content and of the viewport as backstops (a queued chip or composer shrinks the viewport). Headless nsh test lays out synchronously and never shows the lag.
