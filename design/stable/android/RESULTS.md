# Android emulator check (Linux host), 2027-01-02

**Result:** the app builds into an x86_64 `.apk` and runs in an Android 15 (API 35) emulator. It
starts cold in about 0.3–0.4 s and shows the Machines / Pair screen and the Inbox/Machines pill
bar. Logcat shows no crash and no JS error. Two bugs turned up and are fixed in this task: the
doctor missed the SDK platform nsh needs, and the native bridge could not open on Android. One
layout issue is left for a follow-up (see "Still open").

iOS was not tested, because it needs a Mac.

## Installed (user level, no sudo, no dotfile changes)

| What | Where | Size |
|---|---|---|
| Temurin JDK 17.0.21.1 | `~/.local/jdk-17` | 319 MB |
| Android cmdline-tools (latest), platform-tools, emulator 37.3.10 | `~/Android/Sdk` | — |
| build-tools 35.0.1, platforms;android-35, **platforms;android-36** (nsh 0.12 needs it) | `~/Android/Sdk` | — |
| system image `android-35;google_apis;x86_64` (the only one) | `~/Android/Sdk/system-images` | 3.5 GB |
| *Android SDK total* | `~/Android/Sdk` | **5.0 GB** |
| NDK r28c (already present) | `~/Android/android-ndk-r28c`, symlinked as `~/Android/Sdk/ndk/28.2.13676358` | (existing 2.2 GB) |
| AVD `jg35` (2 GB RAM, Google APIs x86_64) | `~/.android/avd/jg35.avd` | 1.6 GB |
| nsh `android` runtime component (nsh downloads it on first package) | `~/.nsh/runtime` | part of 560 MB |
| Android rustc build cache (3 ABIs, incl. the aborted earlier run) | `~/.nsh/cache/rustc` | 7.6 GB |

In total this added about **7 GB** of SDK, JDK and AVD, plus about 7.6 GB of build cache that can
be removed (`~/.nsh/cache/rustc`). `/` had 23–25 GB free afterwards.

Environment, in the shell only:

```sh
export ANDROID_HOME=~/Android/Sdk ANDROID_NDK_HOME=~/Android/Sdk/ndk/28.2.13676358 JAVA_HOME=~/.local/jdk-17
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH
```

All three Android rustup targets were already installed.

## make doctor (after the fixes)

```
Common
  OK      nsh 0.12.0 (app/ext expects nsh-core 0.12.0)
  OK      rustup 1.29.4
  OK      cargo 1.101.0
iOS
  SKIP    iOS checks skipped (macOS only: Xcode is needed to link and sign iOS builds)
Android
  OK      rustup target aarch64-linux-android
  OK      rustup target armv7-linux-androideabi
  OK      rustup target x86_64-linux-android
  OK      Android SDK /home/ibnu/Android/Sdk
  OK      platform-tools (adb)
  OK      build-tools 35.0.1
  OK      platform android-36
  OK      Android NDK 28.2.13676358 at /home/ibnu/Android/Sdk/ndk/28.2.13676358
  OK      java 17.0.21.1
  OK      cargo-ndk (optional; only for the standalone spikes/mobile-sdk build)
  OK      nsh android runtime component

All required items present (0 warning(s)).
```

## Build

- `make android NSH_FLAGS=--abi=x86_64` → `app/.nsh/out/Jonggrang.apk` (26 MB, debug key).
  Package `dev.jonggrang.app` 0.3.0, minSdk 26, target/compileSdk 36, launcher activity
  `com.longbridge.nsh.AppActivity`.
- The first x86_64 `libnsh.so` build took **12 min 42 s**. Rebuilds after a Rust change take a few
  minutes. A plain `make android` builds the default ABI set (this run used
  `--abi=x86_64,arm64-v8a,armeabi-v7a`) and costs roughly that much per ABI. An earlier all-ABI run
  was killed partway through arm64. Only x86_64 was built to completion here, so **the arm64-v8a
  and armeabi-v7a builds are unverified**.

## Emulator run

- `/dev/kvm` was readable and writable, so KVM was used. Emulator:
  `emulator -avd jg35 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect`.
  It booted within a couple of minutes. The emulator was stopped at the end by killing its own PID.
- `adb install -r` succeeded. `am start -W` reported `Status: ok`, a cold start, `TotalTime` 290–403 ms.
- Logcat for the app process showed no `FATAL EXCEPTION`, no native signal and no JS error. The
  only warnings were emulator noise (HWUI 101010-2 format, CPU variant, IME animation timeouts).

### Screenshots

| File | What |
|---|---|
| `01-first-run.png` | First run: Machines tab with the Pair form, and the Inbox/Machines pill bar |
| `02-tabbar-inbox.png` | The Inbox tab selected in the bottom pill bar ("Nothing needs you / Not connected to a machine.") |
| `03-pair-bad-text.png` | Plain text `hello-not-a-link` pasted: accepted in the field, **Pair stays disabled, no hint** |
| `04-pair-bad-link.png` | `jonggrang://pair?ticket=garbage&code=12` → red "invalid input: pairing URI without a version (v=1)" |
| `05-pair-bad-ticket.png` | `jonggrang://pair?v=1&ticket=jgt1garbage&code=ABCD1234` → red "invalid input: bad ticket encoding: non-zero trailing bits at 6" |

The pairing field accepts pasted text (typed in with `adb shell input text`). Links that are
malformed go through the native `inspectUri` and show a red error line. Nothing contacted a host.

## Errors, causes, fixes

1. **`make android` failed: `platforms/android-36/android.jar missing`.** nsh 0.12 compiles the APK
   against android-36, but the doctor accepted any `platforms/android-*` and suggested installing
   35.
   *Fix (`scripts/mobile-doctor.sh`):* the doctor now requires `platforms/android-36/android.jar`
   (MISSING, with the sdkmanager hint). I installed `platforms;android-36`.
2. **The doctor always said "nsh android runtime not installed yet",** even once it was installed.
   `nsh component list` prints its table on **stderr**, and the check read stdout only.
   *Fix:* it now reads `2>&1` and captures the output before grepping, so `pipefail` plus `grep -q`
   cannot make a SIGPIPE look like "not installed".
3. **The app showed "Background: invalid input: neither $XDG_CONFIG_H…" on first run.** An Android
   app process sets neither `$XDG_CONFIG_HOME` nor `$HOME`. `Bridge::open_default` (bridge) and
   `FileStore::jonggrang_default` (SDK) both need one of them, so the device key and machine store
   could not be opened. That breaks pairing and saved machines on Android.
   *Fix (`app/ext/jonggrang-native/src/lib.rs`, `open_bridge()`):* on iOS and Android, when both
   variables are unset, the bridge is opened on the NSH app data dir (`nsh_core::data_dir()`,
   `filesDir/nsh/<app id>` on Android), with the desktop layout kept:
   `<data>/jonggrang/tunnel` for the key and iroh machines, and `<data>/jonggrang-desktop` for lite
   machines. Desktop behaviour is unchanged. After the fix the error is gone (compare the
   screenshots). The APK is not debuggable (`run-as` refused), so I could not list the files the
   app created.

## Still open (not fixed here; outside this task's paths)

- **Empty band under the status bar** (about 105 pt from the top, slightly lighter than the
  background, on every tab root; see all screenshots). A matching band sits behind the pill bar at
  the bottom. Likely cause: `app/src/shell/Mobile.tsx` passes `headerVisible={!ownsChrome(route)}`
  (true) to `NavPage` at index 0, where `header` is `undefined`, so NSH draws an empty header bar.
  Reported to the lead.
- Plain non-link text in the Pairing link field gives no feedback: Pair just stays disabled.
  Errors are the raw SDK strings ("non-zero trailing bits at 6"). These are UX items.
- The Inbox tab root shows no settings gear; `…` sits beside a small title. I did not check whether
  this is intended.
- The app label and icon are set (`application: label='Jonggrang'`, with an `ic_launcher.png` up to
  xxxhdpi). Only the launcher activity has an empty label and icon, so it inherits the app's.

## Untested

- Pairing against a real host (`jonggrang tunnel pair`), iroh/relay connection, lite machines,
  and any connected screen (agents, terminal, files). This was deliberately not done, per the task.
- arm64-v8a / armeabi-v7a builds and a real device.
- iOS (needs macOS with Xcode).
- Release signing (`--keystore`); only the debug key was used.
