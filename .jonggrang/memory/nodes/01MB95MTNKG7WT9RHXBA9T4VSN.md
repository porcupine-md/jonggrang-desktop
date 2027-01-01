---
id: 01MB95MTNKG7WT9RHXBA9T4VSN
kind: fact
title: Bridge typed results are the SDK's structs re-exported under the old names (FileList = api::FilesList …)
about:
- bridge/src/tools.rs
- app/src/screens/files/**
- app/src/store/**
links: []
supersedes: []
by:
  agent: a35
  task: sdk-053
  branch: main
created: 2027-01-01T17:44:30Z
---

Aliases: FileList=api::FilesList, GitChange=GitFileChange, GitHunk=GitDiffHunk. Since 0.53 the fields are i64, FileEntry.kind is r#type (JSON 'type'), and Option flags (capped, git_changed, truncated) are omitted from JSON when None instead of false. HostInfo.harnesses is a Vec and mode a String. GateLog is still a bridge struct (the SDK gives Value).
