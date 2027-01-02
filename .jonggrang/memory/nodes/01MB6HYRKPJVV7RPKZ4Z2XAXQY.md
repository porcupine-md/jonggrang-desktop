---
id: 01MB6HYRKPJVV7RPKZ4Z2XAXQY
kind: gotcha
title: 'Mock setPaneText does not reach pane streams: use appendPane (pushes a data event) in harnesses'
about:
- app/src/screens/**/*.entry.tsx
- app/src/screens/panes/**
links: []
supersedes: []
by:
  agent: a13
  task: pane-ansi-stream
  branch: main
created: 2026-12-31T17:21:55Z
---

panes harness show(text) does setPaneText('') + appendPane(clear-screen + text) + setPaneText(text) so both stream and polling see it. A 0.47 host is simulated by overriding mock.paneStream to emit {type:'error', message:'unsupported: …'} (panes047.entry.tsx).
