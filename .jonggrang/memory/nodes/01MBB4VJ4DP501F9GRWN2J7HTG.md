---
id: 01MBB4VJ4DP501F9GRWN2J7HTG
kind: gotcha
title: 'Headless nsh test: env(safe-area-inset-*) is 0 inside a NavPage, and NavPage''s own padding is not laid out'
about:
- app/src/shell/*.test.tsx
links: []
supersedes: []
by:
  agent: a35
  task: mobile-header-band
  branch: main
created: 2027-01-02T12:09:11Z
---

open({platform:'android', safeArea}) applies insets at the window root (the pill's marginBottom sees them), but a NavStack screen is its own root view with zero insets. Put inset padding on an inner View, and check the top inset on a device/emulator screenshot, not in tests.
