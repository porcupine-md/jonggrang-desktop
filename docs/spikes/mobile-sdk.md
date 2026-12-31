# Spike: jonggrang-sdk on Android and iOS

Question: does `jonggrang2/crates/jonggrang-sdk` (v0.47.0, iroh 1.7, ring, tokio)
build for Android (`aarch64-linux-android`, `x86_64-linux-android`) and iOS
(`aarch64-apple-ios`, `aarch64-apple-ios-sim`)?

Short answer: **yes, with no changes to jonggrang2.** Android builds to a working-looking
`.so` on Linux. The iOS Rust code type-checks for both targets, but a real iOS
link needs macOS with Xcode, because ring and blake3 compile C against the iOS SDK.
Use the feature set `default-features = false, features = ["tls-auto", "mdns"]` on mobile.

Spike crate: `spikes/mobile-sdk/`. It depends on the SDK by path, uses
`crate-type = ["cdylib", "staticlib", "rlib"]`, and exports one C function,
`jg_spike_connect(ticket)`. That function runs `Client::new(DeviceKey::generate())`
and then `connect_ticket`, so the whole iroh stack gets linked in.

Not verified: nothing ran on a device or an emulator, because this box has neither.
Everything below covers build and link only.

## Results

| Target | `mobile` (tls-auto + mdns) | SDK defaults (+ `desktop`) |
|---|---|---|
| aarch64-linux-android | **builds**, `.so` 12.8 MB (release, stripped, thin LTO) | **builds**, `.so` 14.2 MB |
| x86_64-linux-android | **builds**, `.so` 14.0 MB | **builds** |
| aarch64-apple-ios | `cargo check` passes (with stand-in C headers, see below) | `cargo check` passes (same) |
| aarch64-apple-ios-sim | `cargo check` passes (same) | `cargo check` passes (same) |

On Android, the `.so` only needs `libc.so`, `libm.so` and `libdl.so`, and it exports
`jg_spike_connect`. `file` reports `ELF 64-bit … for Android 24, built by NDK r28c`.

## Exact commands

### Android (Linux host)

```sh
rustup target add aarch64-linux-android x86_64-linux-android
cargo install cargo-ndk --locked          # 4.1.2 used
# NDK r28c without sdkmanager/Java (outside the repo):
mkdir -p ~/Android && cd ~/Android
curl -fsSLO https://dl.google.com/android/repository/android-ndk-r28c-linux.zip
unzip -q android-ndk-r28c-linux.zip
# build (from spikes/mobile-sdk)
ANDROID_NDK_HOME=$HOME/Android/android-ndk-r28c \
  cargo ndk -t arm64-v8a -t x86_64 -P 24 -o target/jniLibs build --release
# SDK defaults instead:
#   … build --release --no-default-features --features sdk-defaults
```

The output goes to `target/jniLibs/<abi>/libmobile_sdk_spike.so`, ready for `app/src/main/jniLibs`.
cargo-ndk also copies `libiroh.so` and `libiroh_relay.so` there, because iroh and iroh-relay
declare `crate-type = ["lib", "cdylib"]`. The app doesn't need them: our `.so` does not
depend on them, so leave them out of the APK (or copy only our own `.so`).

`-P 24` (API 24) worked. A higher minimum is fine too; NSH, for example, uses API 26.

### iOS

On macOS with Xcode installed, this is the standard path and should just work. It is not
verified here, because there's no Mac:

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
cargo build --release --target aarch64-apple-ios
cargo build --release --target aarch64-apple-ios-sim
xcodebuild -create-xcframework \
  -library target/aarch64-apple-ios/release/libmobile_sdk_spike.a \
  -library target/aarch64-apple-ios-sim/release/libmobile_sdk_spike.a \
  -output JonggrangSdk.xcframework
```

The app then links the `Security`, `SystemConfiguration` and `CoreFoundation` frameworks,
which security-framework and core-foundation pull in through reqwest/rustls and netwatch.
Expect a large staticlib: the Android `.a` before linking was about 200 MB.
The final linked size is what counts.

On this Linux box, plain `cargo check --target aarch64-apple-ios` fails in build scripts.
cc-rs can't find `xcrun`/`clang`, and with a plain clang it can't find the iOS SDK headers
(`TargetConditionals.h`, `assert.h`). Only the C crates need these:

- `ring` (the TLS provider; on Apple, the SDK's target table always enables iroh's `tls-ring-ml-kem`)
- `blake3` (its C/NEON code; the SDK only sets `pure` on non-ring targets)

To check that every Rust crate compiles for iOS, I gave cc-rs the NDK's clang and a
throwaway include dir. That dir holds a 4-line `TargetConditionals.h`, plus the NDK's libc
headers. `cargo check` never links those C objects, so this only proves the Rust side.
It is **not** a way to build:

```sh
B=$HOME/Android/android-ndk-r28c/toolchains/llvm/prebuilt/linux-x86_64
INC=/some/tmp/dir   # contains TargetConditionals.h: TARGET_OS_MAC/IPHONE/IOS=1, TARGET_OS_OSX=0
CF="-I$INC -isystem $B/sysroot/usr/include -isystem $B/sysroot/usr/include/aarch64-linux-android -Wno-everything"
SDKROOT=$INC CFLAGS_aarch64_apple_ios="$CF" CC_aarch64_apple_ios=$B/bin/clang \
  AR_aarch64_apple_ios=$B/bin/llvm-ar cargo check --target aarch64-apple-ios
# same with _aarch64_apple_ios_sim / --target aarch64-apple-ios-sim
```

Both targets pass with both feature sets.

**These steps need macOS/Xcode:**

- **ring / blake3 (cc):** they need the iOS SDK (`xcrun --sdk iphoneos`). This is the only hard blocker on Linux.
  A pure-Rust iOS build would remove it, but the SDK can't do that today (see "changes" below).
- **fast-apple-datapath:** it builds fine. It is a runtime feature: noq-udp looks up the *private*
  `sendmsg_x`/`recvmsg_x` symbols with `dlsym` at runtime. Private-API use is an App Store review risk,
  so leave it off on iOS. The `mobile` feature set does that: with it, noq-udp gets only `tracing`.
- **portmapper:** it builds for iOS (it adds igd-next, xmltree, netwatch and iroh-metrics), but UPnP/NAT-PMP
  from a phone is of little use, and it adds about 1.4 MB on Android. Leave it off.
- **Linking, signing, and the xcframework:** these need Xcode.

## Feature set to use

```toml
jonggrang-sdk = { version = "0.47", default-features = false, features = ["tls-auto", "mdns"] }
```

- `tls-auto` on Android and iOS resolves to **ring**, through the SDK's target table. Both
  targets have a C cross compiler (the NDK; Xcode), so that's fine.
- Leave out `desktop` (portmapper, metrics, fast-apple-datapath). See above.
- `mdns` is optional. Keep it if finding a host on the LAN matters, but it needs the
  platform setup below. It can also be switched off at runtime with `Client::with_mdns(false)`.

## mDNS: platform requirements

`iroh-mdns-address-lookup` uses `swarm-discovery`, which opens a raw UDP socket and joins
the multicast group 224.0.0.251:5353 (`join_multicast_v4`) for the service `_irohv1._udp`.
It does not use the OS's Bonjour or NSD APIs. That means:

- **iOS**
  - Raw multicast needs the **`com.apple.developer.networking.multicast`** entitlement.
    Apple grants it on request through a developer form, and it is not automatic, so plan for review time.
  - The app also needs `NSLocalNetworkUsageDescription` in Info.plist. The user sees the
    local-network permission prompt.
  - `NSBonjourServices` should list `_irohv1._udp`.
  - Without the entitlement, mDNS fails quietly. The relay and direct addresses from the
    ticket still work, so ship with mDNS off (or tolerant of failure) until the entitlement is granted.
- **Android**
  - The manifest needs `INTERNET`, `ACCESS_NETWORK_STATE` and `CHANGE_WIFI_MULTICAST_STATE`.
  - The Kotlin/Java side must hold a `WifiManager.MulticastLock` while discovery runs.
    Without it, many devices drop incoming multicast. Rust can't take this lock; it needs JNI or the app.

## Other runtime notes (from reading the deps, not tested)

- **DNS on Android:** iroh's resolver (`n0-dns-resolver`) has its own Android and Apple system-config
  readers and falls back to public nameservers. It does not depend on a `/etc/resolv.conf` that Android lacks.
- **rustls-platform-verifier:** it is in the tree on Android, through `reqwest 0.13`. On Android
  it would need JNI initialization plus its Kotlin AAR. iroh doesn't use it, though: iroh hands reqwest
  a preconfigured rustls config (`tls_backend_preconfigured`), and the relay verifier uses
  `webpki-roots`, because iroh's `platform-verifier` feature is off. So no JNI init should be needed.
  Confirm this on a device.
- **Threads:** the spike builds its own multi-thread tokio runtime per call. A real binding
  should keep one runtime alive for the app's lifetime, for example in a UniFFI object or a
  `OnceLock<Runtime>`.

## NSH (nsh.dev)

NSH (longbridge/nsh, "Native Shell") is a Rust UI framework (TSX on QuickJS, or Rust)
that packages whole apps with its own `nsh package --target ios-simulator|android` CLI.
It uses no Xcode project and no Gradle. The APK is assembled with `aapt2`, `zipalign` and `apksigner`.

It also embeds through `cargo xtask ios-embed` / `android-embed`. Those produce a **static**
`NativeShell.xcframework` (arm64 slices for device, simulator and Mac Catalyst; `--dynamic`
is optional) and an `nsh.aar` with `libnsh.so`. Android ABIs are arm64-v8a,
armeabi-v7a and x86_64, the minimum is API 26, and iOS starts at 15.0.

It documents nothing about cargo-ndk, UniFFI, iroh, or multicast entitlements. Its only
network note says iOS "may ask the user for local network access". In short, NSH confirms the
standard layout: static xcframework on iOS, `.so` in an AAR on Android. It offers no shortcut for the blockers above.

## Changes jonggrang2 would need (for the lead to propose; nothing edited)

None are required to build. These would help:

1. **Add a `mobile` feature, or document one:** `mobile = ["tls-auto", "mdns"]`, with a
   README note that mobile apps use `default-features = false, features = ["mobile"]`.
   This stops apps from pulling in `desktop`'s private-API fast datapath on iOS.
2. **Pure-Rust option for Apple and Android (optional):** the target table forces
   `iroh/tls-ring-ml-kem` on `target_vendor = "apple"` and `target_os = "android"`, and blake3's C
   code is enabled there, so `tls-rustcrypto` can't avoid C on those targets. If Linux-only CI for iOS
   is wanted, gate that table behind a feature (for example `ring-auto`, on by default),
   so `default-features = false, features = ["tls-rustcrypto", …]` stays C-free everywhere.
   Otherwise, iOS CI needs a macOS runner, which is the normal choice.
3. **mDNS on iOS:** document the multicast entitlement, `NSLocalNetworkUsageDescription`
   and `NSBonjourServices = _irohv1._udp`. Make sure a failed multicast join only logs
   and never fails `Client::connect`. Not tested here, so this needs a device check.
4. **Android multicast:** document that the host app must hold a `MulticastLock`,
   or expose a hook so a binding can take it.
5. **Bindings (follow-up, not this spike):** a UniFFI (or C ABI) wrapper crate that owns one
   tokio runtime, ships with the SDK, and is built with `cargo ndk` and an xcframework in CI.
