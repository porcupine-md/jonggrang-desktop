---
id: 01MBA3H5ZQF9EGZZ66P3QXST30
kind: fact
title: 'The desktop app is never a candi geometry client: operator only, no attach/term stream'
about:
- app/src/store/**
- app/src/screens/panes/**
- bridge/**
- app/ext/jonggrang-native/**
links: []
supersedes: []
by:
  agent: a35
  task: scroll-jump-geometry
  branch: main
created: 2027-01-02T02:26:48Z
---

candi lets only attach clients with a shell surface claim a tab's geometry (client_views.rs claim_shell_tab_geometry). The app speaks only the operator (iroh operator / lite / stdio mcp --operator), never calls Session::terminal, and its Terminal view reads pane/subscribe with no size sent. A pane jump while the app is connected needs a second real candi client (an ssh attach --remote or another TUI); the fix there is attach --follow-size (0.54). If a future view opens a term stream, open it only while the user types there and pass --follow-size. Call audit: design/stable/scroll-jump/CALLS.md.
