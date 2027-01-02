---
id: 01MB8J7PPZBFZ7F6CD1XPZ362X
kind: fact
title: pane_split / tab_create replies are candi's objects, with bare pane ids
about:
- app/src/store/store.ts
- app/src/store/mock.ts
- app/ext/jonggrang-native/src/lib.rs
links: []
supersedes: []
by:
  agent: a40
  task: t5
  branch: main
created: 2027-01-01T12:05:17Z
---

The operator passes candi's reply through: pane_split → {type:"pane_info", pane:{pane_id:"w1:p2", tab_id, workspace_id, cwd,...}}; tab_create → {type:"tab_created", root_pane:{pane_id,...}, tab:{tab_id,...}} (../jonggrang2 crates/jg-runtime/src/fixtures/pane_split.json, tab_create.json). The ids are bare; store.newPaneOf qualifies them (split: source pane's session; tab_create: own session). Mocks must use these shapes, not {pane:"w1:p9"}.
