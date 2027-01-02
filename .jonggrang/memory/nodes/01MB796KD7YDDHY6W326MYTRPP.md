---
id: 01MB796KD7YDDHY6W326MYTRPP
kind: fact
title: CI installs appimagetool 1.9.1 (sha256-pinned) and sets NSH_APPIMAGETOOL; the no-icon AppImage skip is gone
about:
- .github/**
links: []
supersedes:
- 01MB76N3EJVAFPV8N3N9020RHZ
by:
  agent: a23
  task: ci-fix-linux
  branch: main
created: 2027-01-01T00:08:09Z
---

nsh looks for appimagetool on PATH or in NSH_APPIMAGETOOL; setup-nsh does not provide it. build.yml downloads https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage (sha256 ed4ce84f…eb0) and sets APPIMAGE_EXTRACT_AND_RUN=1 so no FUSE is needed. Bumping the version means updating URL + sha together.
