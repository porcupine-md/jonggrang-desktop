---
id: 01MB795EBDEHJ6X8P10CYDT28Z
kind: fact
title: 'Logo source geometry: temple grid origin (680,436) pitch 25.6px; the </> mark is on a 3/4-cell pitch (~19.5px)'
about:
- app/assets/icon*
- app/src/ui/Logo.tsx
- design/**
links: []
supersedes: []
by:
  agent: a26
  task: logo-code-mark
  branch: main
created: 2027-01-01T00:07:31Z
---

In design/refs/logo-source.jpeg (2048²) the temple's 27x36 grid starts at about x680 y436 with a 25.6px pitch. The </> mark uses a finer pixel (0.75 cell), not a half cell: chevrons span temple units x 9.0-11.25 and 15.5-17.75, y 16.0-19.75; the slash steps are at y 15.5/17.0/18.75/20.25. icon.svg maps unit u to 296+16u, v to 224+16v.
