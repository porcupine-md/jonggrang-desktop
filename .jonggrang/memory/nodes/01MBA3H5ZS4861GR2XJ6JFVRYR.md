---
id: 01MBA3H5ZS4861GR2XJ6JFVRYR
kind: gotcha
title: Measure candi pane sizes from pane/subscribe frames; one +1 col at agent start is normal
about:
- design/stable/scroll-jump/**
- scripts/e2e-real/**
links: []
supersedes: []
by:
  agent: a35
  task: scroll-jump-geometry
  branch: main
created: 2027-01-02T02:26:48Z
---

candi_call pane.list is refused without candi_call:true and --mode full. design/stable/scroll-jump/sidecar.py reads snapshot/resize frames instead and re-subscribes when a worker returns in a new pane. When Claude enters its alternate screen, candi reclaims the scrollbar gutter: the pane gets 1 column wider once and repaints. That is not the geometry flip. run.sh tears the team down right after its last flow, so a sidecar check timed after that measures nothing.
