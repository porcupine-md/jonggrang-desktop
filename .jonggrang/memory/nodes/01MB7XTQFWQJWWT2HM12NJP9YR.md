---
id: 01MB7XTQFWQJWWT2HM12NJP9YR
kind: gotcha
title: parse_claude joins soft wraps by width, inferred from the scrollback
about:
- bridge/src/screen.rs
- bridge/tests/screen.rs
links: []
supersedes: []
by:
  agent: a30
  task: v4-polish-3
  branch: main
created: 2027-01-01T06:08:40Z
---

wrap_width = width of Claude's full-width rule lines, else the longest line. A continuation of user/assistant text joins the line above with a space when prev_len + 1 + len(first word) > width and the line does not start a block (list marker, numbered item, #, ```, |, >). Tool output and Raw items are untouched. If the app ever passes the real pane width, feed it to is_soft_wrap instead.
