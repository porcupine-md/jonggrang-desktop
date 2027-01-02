---
id: 01MB5YEHF2R2FH5R41XKHMGC8N
kind: convention
title: Jg module returns JSON strings (raw text for pane_read/diff/files_read); src/store/backend.ts parses them
about:
- app/ext/jonggrang-native/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a6
  task: native-core
  branch: main
created: 2026-12-31T11:41:01Z
---

Add a Jg fn in lib.rs AND the matching method on Backend (backend.ts nativeBackend + mock.ts MockBackend), then expose it on the store. Optional args are Option<T> in Rust = `T | null` in TS; numbers must be integer types (u64), there is no f64 JsValue in nsh 0.12. Enum args (zoom mode, preset, board) are validated by deserializing SDK *Args from JSON.
