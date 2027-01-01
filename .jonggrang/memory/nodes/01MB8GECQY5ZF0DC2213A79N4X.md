---
id: 01MB8GECQY5ZF0DC2213A79N4X
kind: convention
title: Lists that update live use ui/holdOrder heldList + listHover so rows don't move under the pointer
about:
- app/src/ui/holdOrder.ts
- app/src/screens/inbox/**
- app/src/screens/board/**
- app/src/shell/Sidebar.tsx
links: []
supersedes: []
by:
  agent: a42
  task: v6-stable-lists
  branch: main
created: 2027-01-01T11:33:59Z
---

heldList(items, key, hover.over) returns Held{key,item,gone}; spread hover.hoverProps on the Scroll. Render gone rows faded with pointerEvents none and a '-gone' testID suffix (the live row may reappear with the same id). nsh tests: app.hover(sel) enters, hovering another element outside (e.g. id:inbox-header, id:board-filter) leaves. Triggering a change during hover needs a delayed hook or timer, since pressing a hook button outside the list moves the pointer off it.
