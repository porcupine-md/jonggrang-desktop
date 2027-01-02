#!/usr/bin/env bash
# Checks what the mobile (iOS / Android) builds of app/ need and prints one
# OK / MISSING / WARN / SKIP line per item, with an install hint.
# Exits non-zero when a required item is missing.
#
#   scripts/mobile-doctor.sh            # check both platforms
#   scripts/mobile-doctor.sh ios        # only the common + iOS checks
#   scripts/mobile-doctor.sh android    # only the common + Android checks
#   scripts/mobile-doctor.sh --print-targets ios|android
#                                       # print the rustup targets, one per line
#
# What nsh 0.12 needs (from `nsh package --help` and its error messages):
# - Android: ANDROID_HOME (or ANDROID_SDK_ROOT) pointing at an Android SDK with
#   platform-tools, build-tools (nsh suggests 35.0.1), platforms;android-36
#   (nsh compiles against its android.jar) and an NDK under
#   $ANDROID_HOME/ndk/<version> (or ANDROID_NDK_HOME); r28c was used in the
#   spike. nsh drives the NDK clang itself, so cargo-ndk is not required.
#   Default APK ABIs: arm64-v8a + armeabi-v7a; x86_64 for the emulator.
# - iOS: macOS with Xcode (xcrun, simctl, actool, devicectl). No CocoaPods.
set -uo pipefail

IOS_TARGETS=(aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios)
ANDROID_TARGETS=(aarch64-linux-android armv7-linux-androideabi x86_64-linux-android)
# SDK platform nsh 0.12 builds against (its error names platforms;android-36).
ANDROID_PLATFORM=36

if [[ "${1:-}" == "--print-targets" ]]; then
  case "${2:-}" in
    ios) printf '%s\n' "${IOS_TARGETS[@]}" ;;
    android) printf '%s\n' "${ANDROID_TARGETS[@]}" ;;
    *) echo "usage: $0 --print-targets ios|android" >&2; exit 2 ;;
  esac
  exit 0
fi

WANT="${1:-all}"
case "$WANT" in
  all | ios | android) ;;
  *) echo "usage: $0 [all|ios|android]" >&2; exit 2 ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OS="$(uname -s)"
missing=0
warned=0

if [[ -t 1 ]]; then
  G=$'\e[32m' R=$'\e[31m' Y=$'\e[33m' D=$'\e[2m' N=$'\e[0m'
else
  G='' R='' Y='' D='' N=''
fi

ok() { printf '  %sOK%s      %s\n' "$G" "$N" "$*"; }
miss() { # miss <what> <hint>
  printf '  %sMISSING%s %s\n' "$R" "$N" "$1"
  printf '          %s-> %s%s\n' "$D" "$2" "$N"
  missing=$((missing + 1))
}
warn() { # warn <what> <hint>
  printf '  %sWARN%s    %s\n' "$Y" "$N" "$1"
  [[ -n "${2:-}" ]] && printf '          %s-> %s%s\n' "$D" "$2" "$N"
  warned=$((warned + 1))
}
skip() { printf '  %sSKIP%s    %s\n' "$D" "$N" "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

installed_targets=""
if have rustup; then
  installed_targets="$(rustup target list --installed 2>/dev/null)"
fi
check_targets() { # check_targets <setup-target> <triple>...
  local setup="$1"
  shift
  local t
  for t in "$@"; do
    if ! have rustup; then
      miss "rustup target $t" "install rustup first"
    elif grep -qx "$t" <<<"$installed_targets"; then
      ok "rustup target $t"
    else
      miss "rustup target $t" "rustup target add $t   (or: make $setup)"
    fi
  done
}

# ---------------------------------------------------------------- common
echo "Common"

want_nsh=""
cargo_toml="$ROOT/app/ext/jonggrang-native/Cargo.toml"
if [[ -f "$cargo_toml" ]]; then
  want_nsh="$(sed -n 's/^nsh-core *= *"\([0-9.]*\)".*/\1/p' "$cargo_toml" | head -n1)"
fi
if have nsh; then
  got_nsh="$(nsh --version 2>/dev/null | awk '{print $2}')"
  if [[ -z "$want_nsh" ]]; then
    ok "nsh $got_nsh (could not read the expected version from $cargo_toml)"
  elif [[ "$got_nsh" == "$want_nsh" ]]; then
    ok "nsh $got_nsh (app/ext expects nsh-core $want_nsh)"
  else
    miss "nsh $got_nsh, but app/ext/jonggrang-native pins nsh-core $want_nsh" \
      "install the matching release: curl -fsSL https://nsh.dev/install.sh | sh (see README Requirements)"
  fi
else
  miss "nsh" "curl -fsSL https://nsh.dev/install.sh | sh   (v${want_nsh:-0.12.0})"
fi

if have rustup; then
  ok "rustup $(rustup --version 2>/dev/null | awk '{print $2; exit}')"
else
  miss "rustup" "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
fi
if have cargo; then
  ok "cargo $(cargo --version 2>/dev/null | awk '{print $2}')"
else
  miss "cargo / rustc" "rustup default stable"
fi

# ---------------------------------------------------------------- iOS
if [[ "$WANT" == all || "$WANT" == ios ]]; then
  echo "iOS"
  if [[ "$OS" != Darwin ]]; then
    skip "iOS checks skipped (macOS only: Xcode is needed to link and sign iOS builds)"
  else
    check_targets setup-ios "${IOS_TARGETS[@]}"
    if have xcode-select && xcode-select -p >/dev/null 2>&1; then
      ok "Xcode developer dir $(xcode-select -p)"
    else
      miss "Xcode" "install Xcode from the App Store, then: sudo xcode-select -s /Applications/Xcode.app"
    fi
    if have xcrun && xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>&1; then
      ok "iOS SDK $(xcrun --sdk iphoneos --show-sdk-version 2>/dev/null)"
    else
      miss "iOS SDK (xcrun --sdk iphoneos)" "install Xcode (not only the Command Line Tools) and open it once"
    fi
    if have xcrun && xcrun simctl list runtimes 2>/dev/null | grep -q '^iOS'; then
      ok "iOS simulator runtime"
    else
      warn "no iOS simulator runtime (needed by make run-ios)" "xcodebuild -downloadPlatform iOS"
    fi
    if have xcrun && xcrun devicectl --version >/dev/null 2>&1; then
      ok "xcrun devicectl (physical devices)"
    else
      warn "xcrun devicectl not found (physical devices need Xcode 15+)" ""
    fi
  fi
fi

# ---------------------------------------------------------------- Android
if [[ "$WANT" == all || "$WANT" == android ]]; then
  echo "Android"
  check_targets setup-android "${ANDROID_TARGETS[@]}"

  sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  if [[ -z "$sdk" ]]; then
    miss "ANDROID_HOME (Android SDK)" \
      "install the Android SDK command-line tools (https://developer.android.com/studio#command-tools) and export ANDROID_HOME=<sdk dir>"
  elif [[ ! -d "$sdk" ]]; then
    miss "ANDROID_HOME=$sdk (not a directory)" "point ANDROID_HOME at the Android SDK"
  else
    ok "Android SDK $sdk"
    if [[ -x "$sdk/platform-tools/adb" ]]; then
      ok "platform-tools (adb)"
    else
      miss "platform-tools (adb)" "sdkmanager \"platform-tools\""
    fi
    bt="$(ls -1 "$sdk/build-tools" 2>/dev/null | sort -V | tail -n1)"
    if [[ -n "$bt" ]]; then
      ok "build-tools $bt"
    else
      miss "build-tools" "sdkmanager \"build-tools;35.0.1\""
    fi
    # nsh 0.12 compiles the APK against android-36's android.jar and fails
    # without it, whatever other platforms are installed.
    if [[ -f "$sdk/platforms/android-$ANDROID_PLATFORM/android.jar" ]]; then
      ok "platform android-$ANDROID_PLATFORM"
    else
      miss "platform android-$ANDROID_PLATFORM (nsh compiles against it)" \
        "sdkmanager \"platforms;android-$ANDROID_PLATFORM\""
    fi
  fi

  ndk="${ANDROID_NDK_HOME:-}"
  if [[ -z "$ndk" && -n "$sdk" && -d "$sdk/ndk" ]]; then
    ndk_ver="$(ls -1 "$sdk/ndk" 2>/dev/null | sort -V | tail -n1)"
    [[ -n "$ndk_ver" ]] && ndk="$sdk/ndk/$ndk_ver"
  fi
  if [[ -n "$ndk" && -d "$ndk/toolchains/llvm/prebuilt" ]]; then
    rev="$(sed -n 's/^Pkg.Revision *= *//p' "$ndk/source.properties" 2>/dev/null)"
    ok "Android NDK ${rev:-?} at $ndk"
    if [[ -z "$sdk" || "$ndk" != "$sdk"/ndk/* ]]; then
      warn "the NDK is not under \$ANDROID_HOME/ndk/; nsh looks there" \
        "sdkmanager \"ndk;28.2.13676358\" (r28c), or link it: ln -s $ndk \$ANDROID_HOME/ndk/<version>"
    fi
  elif [[ -n "$ndk" ]]; then
    miss "Android NDK at $ndk (no toolchains/llvm/prebuilt)" "sdkmanager \"ndk;28.2.13676358\" (r28c)"
  else
    miss "Android NDK" "sdkmanager \"ndk;28.2.13676358\" (r28c), or set ANDROID_NDK_HOME"
  fi

  if have java; then
    ok "java $(java -version 2>&1 | awk -F'"' '/version/ {print $2; exit}')"
  else
    warn "java not found (sdkmanager and apksigner need a JDK 17+)" \
      "install a JDK 17+ (e.g. Temurin) and put it on PATH or set JAVA_HOME"
  fi
  if have cargo-ndk; then
    ok "cargo-ndk (optional; only for the standalone spikes/mobile-sdk build)"
  else
    skip "cargo-ndk not installed (optional; nsh does not need it)"
  fi
  if have nsh; then
    # nsh 0.12 prints the component table on stderr, so read both streams.
    # Capture first: with pipefail, grep -q closing the pipe early would make
    # nsh die of SIGPIPE and the check report "not installed".
    components="$(nsh component list 2>&1)"
    if grep -Eq '^android +installed' <<<"$components"; then
      ok "nsh android runtime component"
    else
      skip "nsh android runtime not installed yet (nsh downloads it on first use, or: nsh component add android)"
    fi
  fi
fi

echo
if ((missing > 0)); then
  echo "${R}$missing required item(s) missing${N}, $warned warning(s)."
  exit 1
fi
echo "${G}All required items present${N} ($warned warning(s))."
