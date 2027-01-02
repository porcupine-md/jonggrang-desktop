---
id: 01MB85JF6R5J7NE2CQQNB79FWW
kind: gotcha
title: JSX string attributes don't process backslash escapes in nsh TSX
about:
- app/src/**/*.tsx
links: []
supersedes: []
by:
  agent: a35
  task: c1-icons-kit
  branch: main
created: 2027-01-01T08:23:58Z
---

keys="⌘\\" renders two backslashes. Write keys={"⌘\\"} (a JS expression) to get ⌘\. Also app.texts on a View container returns one joined string, so compare with join("") and no spaces.
