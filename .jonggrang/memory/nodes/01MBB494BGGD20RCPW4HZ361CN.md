---
id: 01MBB494BGGD20RCPW4HZ361CN
kind: fact
title: 'Android emulator setup on this host: AVD jg35 + env, x86_64-only build for the emulator'
about:
- design/stable/android/**
- Makefile
links: []
supersedes: []
by:
  agent: a35
  task: android-emulator-check
  branch: main
created: 2027-01-02T11:59:07Z
---

JDK ~/.local/jdk-17, SDK ~/Android/Sdk (NDK r28c symlinked in ndk/28.2.13676358), AVD jg35 (android-35 google_apis x86_64). KVM works. Use make android NSH_FLAGS=--abi=x86_64: a cold libnsh.so build takes ~13 min per ABI. The APK is not debuggable (no run-as). Details in design/stable/android/RESULTS.md.
