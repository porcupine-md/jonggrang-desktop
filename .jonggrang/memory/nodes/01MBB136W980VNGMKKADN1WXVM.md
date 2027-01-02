---
id: 01MBB136W980VNGMKKADN1WXVM
kind: fact
title: nsh 0.12 Android packaging needs ANDROID_HOME with the NDK under $ANDROID_HOME/ndk/<ver>; cargo-ndk is not needed
about:
- Makefile
- scripts/mobile-doctor.sh
- app/nsh.json
links: []
supersedes: []
by:
  agent: a35
  task: mobile-makefile
  branch: main
created: 2027-01-02T11:03:27Z
---

nsh package --target android first builds the JS bundle, then fails with 'Android SDK not found: install it and set ANDROID_HOME'. It also wants platform-tools/adb and build-tools (it suggests 35.0.1). The default APK ABIs are arm64-v8a + armeabi-v7a (x86_64 is optional), so the rustup targets are aarch64-linux-android, armv7-linux-androideabi and x86_64-linux-android. The r28c NDK's sdkmanager id is ndk;28.2.13676358. `make doctor` (scripts/mobile-doctor.sh) checks all of this.
