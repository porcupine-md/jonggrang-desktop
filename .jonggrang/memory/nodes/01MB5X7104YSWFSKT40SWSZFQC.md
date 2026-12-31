---
id: 01MB5X7104YSWFSKT40SWSZFQC
kind: decision
title: 'Mobile feature set: jonggrang-sdk default-features=false, features=[tls-auto, mdns]'
about:
- spikes/mobile-sdk/**
- docs/spikes/**
links: []
supersedes: []
by:
  agent: a6
  task: sdk-mobile
  branch: main
created: 2026-12-31T11:19:26Z
---

Drop `desktop`: its fast-apple-datapath dlsyms private sendmsg_x/recvmsg_x (App Store risk), portmapper is useless on phones (+1.4 MB).
