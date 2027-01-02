---
id: 01MB8YGXDG544B0NWRG30KWSXR
kind: gotcha
title: First run defaults to the most recently used running project; real-host harnesses must pick the throwaway one by filter
about:
- scripts/e2e-real/**
- design/stable/**
links: []
supersedes: []
by:
  agent: a40
  task: stable-robustness
  branch: main
created: 2027-01-01T15:40:02Z
---

Busy real projects on the host (jonggrang2 etc.) outrank a fresh throwaway project, so e2e.py flow 1's plain 'Open app' can open the wrong project. Also, the app's and the CLI's activity order race, so a row index cannot be computed up front. What works: click 'Show all N' (440,599), click the filter (600,438), type the project name, then click the one row left (560,472).
