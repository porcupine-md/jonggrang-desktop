---
id: 01MB8JVZ29PPPK9PQENHBQAPNV
kind: fact
title: 'Measure pane output latency without input: write a marker to the shell''s /dev/pts, poll with import'
about:
- design/previews/**
links: []
supersedes: []
by:
  agent: a41
  task: terminal-realhost
  branch: main
created: 2027-01-01T12:16:21Z
---

Find the pane's bash by cwd (/proc/<pid>/cwd) and its pts (fd/0), printf a line to it, then loop import -crop + compare -metric AE (about 65 ms per frame). 0.51 stdio host: about 380 ms unfocused, about 255 ms focused.
