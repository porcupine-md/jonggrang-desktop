---
id: 01MB6HWPAXMVWPX33R5T19WG1C
kind: convention
title: 'Native tool errors are ''[code] tool: message''; ''unsupported: …'' for old hosts; plain when the host sent no code'
about:
- app/ext/jonggrang-native/**
- app/src/screens/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a14
  task: native-error-codes
  branch: main
created: 2026-12-31T17:20:47Z
---

app/ext/jonggrang-native tool_err: is_unsupported → 'unsupported: {e}'. Error::Tool{code: None} → '{tool}: {message}'. Everything else → '[{e.code()}] {e}' (non-Tool variants too, e.g. '[mode] mode too low: …', '[refused] refused by the host: …'). Parse it with files/model.ts errorInfo(). This supersedes the gotcha that said tool_err drops the code.
