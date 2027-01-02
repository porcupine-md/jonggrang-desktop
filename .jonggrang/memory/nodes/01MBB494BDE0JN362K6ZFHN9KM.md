---
id: 01MBB494BDE0JN362K6ZFHN9KM
kind: gotcha
title: nsh 0.12 Android packaging needs platforms;android-36 even when the doctor lists another platform
about:
- scripts/mobile-doctor.sh
- Makefile
links: []
supersedes: []
by:
  agent: a35
  task: android-emulator-check
  branch: main
created: 2027-01-02T11:59:07Z
---

nsh package --target android compiles against $ANDROID_HOME/platforms/android-36/android.jar. mobile-doctor.sh now checks for exactly that (ANDROID_PLATFORM=36); bump it with nsh.
