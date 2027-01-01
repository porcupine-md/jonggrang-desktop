#!/usr/bin/env bash
# Real-host end-to-end run of the desktop app's core flows (see README.txt here).
#
# Creates a throwaway project with a unique name (claude haiku lead + 1 worker, --ask so Claude
# prompts), starts the app from app/ under Xvfb, drives it with xdotool (e2e.py) and checks each
# step by state (read-only operator calls, the app's storage) plus a screenshot. Output:
# design/stable/e2e-<timestamp>/report.md and the shots. Everything is torn down on exit, also on
# failure or Ctrl+C: the app and Xvfb (by saved PID only), the team (jonggrang down), the project
# record, and ~/.config/jonggrang-desktop is restored from a backup and sha256-verified.
#
# Usage: scripts/e2e-real/run.sh [--keep] [--only 1,2,5] [--frozen]
#        scripts/e2e-real/run.sh --robust [--minutes N] [--idle] [--keep]
#   --keep       leave the throwaway project folder (the team is still stopped)
#   --only LIST  run only these flows (flow 1 always runs: the others need the app open)
#   --frozen     run a frozen copy of HEAD's app/ + bridge/ (default with --robust)
#   --robust     robustness run (robust.py): operator-kill and sleep/wake recovery, team restart,
#                then a soak sampled every minute; report in design/stable/soak/<stamp>/
#   --minutes N  soak length (default 60)
#   --idle       soak with no prompts and skip the recovery checks (an idle control run)
# Env: E2E_BASE (where the throwaway project goes, default $TMPDIR or /tmp),
#      E2E_APP_DIR (the app to run, default <repo>/app, or the frozen copy), E2E_OUT (output
#      folder), E2E_FROZEN_DIR (where the frozen copy lives, default ~/.cache/jg-e2e/frozen),
#      ROBUST_RSS_FAIL_PCT_H / ROBUST_RSS_WARN_PCT_H / ROBUST_RECOVERY_S / ROBUST_SLEEP_S.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BASE="${E2E_BASE:-${TMPDIR:-/tmp}}"
CFG="$HOME/.config/jonggrang-desktop"
KEEP=0
ONLY=""
ROBUST=0
MINUTES=60
IDLE=0
FROZEN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1 ;;
    --only) ONLY="$2"; shift ;;
    --frozen) FROZEN=1 ;;
    --robust) ROBUST=1; FROZEN=1 ;;
    --minutes) MINUTES="$2"; shift
      case "$MINUTES" in ''|*[!0-9]*) echo "--minutes needs a whole number" >&2; exit 2 ;; esac ;;
    --idle) IDLE=1 ;;
    -h|--help) sed -n '2,28p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ "$ROBUST" = 0 ] && { [ "$IDLE" = 1 ] || [ "$MINUTES" != 60 ]; }; then
  echo "--minutes and --idle go with --robust" >&2; exit 2
fi

if [ "$ROBUST" = 1 ]; then
  NAME="jgrob-${STAMP#20}-$RANDOM"
  OUT="${E2E_OUT:-$REPO/design/stable/soak/$STAMP}"
else
  NAME="jge2e-${STAMP#20}-$RANDOM"
  OUT="${E2E_OUT:-$REPO/design/stable/e2e-$STAMP}"
fi
WORK="$(mktemp -d "$BASE/jg-e2e-work.XXXXXX")"
PROJ="$BASE/$NAME"

say() { printf '[e2e %s] %s\n' "$(date +%H:%M:%S)" "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "missing: $1" >&2; exit 2; }; }
for t in jonggrang nsh Xvfb xdotool import python3 git sha256sum claude tar; do need "$t"; done

# ---- the app to run: the live checkout, or a frozen copy of HEAD ----------------------------
# nsh's dev server rebuilds (and the app reloads) when any file under app/ changes, including
# other agents' edits in this shared checkout. A frozen copy is `git archive HEAD app bridge`
# (the native extension builds bridge/ by relative path). It is kept between runs with its
# target/ folder, so only the first run after a commit rebuilds from scratch.
if [ -n "${E2E_APP_DIR:-}" ]; then
  APP_DIR="$E2E_APP_DIR"; APP_FROM="E2E_APP_DIR"
elif [ "$FROZEN" = 1 ]; then
  FROZEN_DIR="${E2E_FROZEN_DIR:-$HOME/.cache/jg-e2e/frozen}"
  HEAD_SHA="$(git -C "$REPO" rev-parse HEAD)"
  if [ "$(cat "$FROZEN_DIR/COMMIT" 2>/dev/null)" != "$HEAD_SHA" ]; then
    printf '[e2e %s] freezing app/ + bridge/ at %s into %s\n' "$(date +%H:%M:%S)" "${HEAD_SHA:0:7}" "$FROZEN_DIR"
    mkdir -p "$FROZEN_DIR"
    # Drop the old sources, keep the build folders (target/) so the rebuild is incremental.
    find "$FROZEN_DIR" -mindepth 1 -maxdepth 1 ! -name app ! -name bridge -exec rm -rf {} +
    for d in app bridge; do
      [ -d "$FROZEN_DIR/$d" ] && find "$FROZEN_DIR/$d" -mindepth 1 -maxdepth 1 ! -name target -exec rm -rf {} +
    done
    git -C "$REPO" archive HEAD app bridge | tar -x -C "$FROZEN_DIR" || { echo "git archive failed" >&2; exit 2; }
    echo "$HEAD_SHA" >"$FROZEN_DIR/COMMIT"
  fi
  APP_DIR="$FROZEN_DIR/app"; APP_FROM="frozen copy of ${HEAD_SHA:0:7}"
else
  APP_DIR="$REPO/app"; APP_FROM="live checkout"
fi

mkdir -p "$OUT"
TEARDOWN_LOG="$WORK/teardown.txt"
: > "$TEARDOWN_LOG"
XVFB_PID="" APP_PID="" TEAM_UP=0 CFG_SAVED=0

# ---- teardown: runs on every exit ---------------------------------------------------------

stop_app() {
  [ -f "$WORK/app.pid" ] && APP_PID="$(cat "$WORK/app.pid")"
  if [ -n "$APP_PID" ] && kill -0 "$APP_PID" 2>/dev/null; then
    kill -TERM -- "-$APP_PID" 2>/dev/null || kill -TERM "$APP_PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$APP_PID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$APP_PID" 2>/dev/null || true
  fi
  APP_PID=""
}

teardown() {
  local rc=$?
  trap - EXIT INT TERM
  say "teardown"
  stop_app
  if [ -n "$XVFB_PID" ]; then kill "$XVFB_PID" 2>/dev/null; fi
  if [ "$TEAM_UP" = 1 ]; then
    jonggrang down --root "$PROJ" --yes >>"$TEARDOWN_LOG" 2>&1 \
      && echo "- team stopped (jonggrang down)" >>"$TEARDOWN_LOG.md" \
      || echo "- **jonggrang down failed**: see the run's console" >>"$TEARDOWN_LOG.md"
    jonggrang projects forget "$PROJ" >>"$TEARDOWN_LOG" 2>&1 \
      && echo "- project record forgotten" >>"$TEARDOWN_LOG.md"
  fi
  if [ "$CFG_SAVED" = 1 ]; then
    rm -rf "$CFG" && cp -a "$WORK/cfg-backup/jonggrang-desktop" "$CFG"
    if (cd "$CFG" && sha256sum -c --quiet "$WORK/cfg.sha256") >>"$TEARDOWN_LOG" 2>&1; then
      echo "- ~/.config/jonggrang-desktop restored, sha256 verified ($(wc -l <"$WORK/cfg.sha256") files)" >>"$TEARDOWN_LOG.md"
    else
      echo "- **~/.config/jonggrang-desktop differs from the backup**: tell the lead (backup: $WORK/cfg-backup)" >>"$TEARDOWN_LOG.md"
      KEEP=1
    fi
  fi
  if [ "$KEEP" = 0 ] && [ -d "$PROJ" ]; then rm -rf "$PROJ"; fi
  if [ -f "$OUT/report.md" ]; then
    { echo; echo "## Teardown"; echo; cat "$TEARDOWN_LOG.md" 2>/dev/null
      echo "- candi session \`$NAME\` is left for the lead to stop (\`jonggrang runtime session stop $NAME\`)"; } >>"$OUT/report.md"
  fi
  [ "$KEEP" = 0 ] && rm -rf "$WORK/data" "$WORK/cfg-backup"
  say "report: $OUT/report.md"
  say "SESSION TO STOP (lead): $NAME"
  exit "$rc"
}
trap teardown EXIT
trap 'exit 130' INT TERM

# ---- config backup (protocol: only XDG_DATA_HOME is isolated) -------------------------------

if [ -d "$CFG" ]; then
  mkdir -p "$WORK/cfg-backup"
  cp -a "$CFG" "$WORK/cfg-backup/" && (cd "$CFG" && sha256sum -- * >"$WORK/cfg.sha256") && CFG_SAVED=1
fi
mkdir -p "$WORK/data/dev.jonggrang.app"
# --robust: the app prints a [jg-diag] line a minute (app/src/store/diag.ts) when this Storage key
# is set before launch.
[ "$ROBUST" = 1 ] && echo '{"jonggrang.diag":"60"}' >"$WORK/data/dev.jonggrang.app/storage.json"

# ---- the throwaway project ------------------------------------------------------------------

say "project $NAME in $PROJ"
mkdir -p "$PROJ/.claude"
cat >"$PROJ/.claude/settings.json" <<'JSON'
{
  "permissions": {
    "allow": ["mcp__jonggrang__*", "Bash(jonggrang:*)", "Bash(echo:*)", "Bash(sleep:*)", "Bash(python3 -c:*)", "Bash(test:*)",
              "Bash(cat:*)", "Bash(ls:*)", "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)"],
    "ask": ["Bash(rm:*)"],
    "deny": ["mcp__jonggrang__review_approve", "mcp__jonggrang__review_reject", "Bash(jonggrang review:*)"]
  }
}
JSON
printf '# %s\n\nThrowaway project of the desktop app e2e run.\n' "$NAME" >"$PROJ/README.md"
git -C "$PROJ" init -q
git -C "$PROJ" add README.md .claude/settings.json
git -C "$PROJ" -c user.name=jg-e2e -c user.email=jg-e2e@localhost commit -qm "e2e: init"

say "starting the team (haiku lead + worker, --ask)"
TEAM_UP=1
if ! jonggrang up --root "$PROJ" -s "$NAME" --lead claude:haiku --workers claude:haiku --ask \
    --no-files --no-git --no-interactive >"$WORK/up.log" 2>&1; then
  say "jonggrang up failed:"; tail -20 "$WORK/up.log"; exit 1
fi
# A reviewer with no pane: a task whose gate passes then waits in `approval`, and the app
# approves it (flow 10). Nothing answers as this reviewer.
jonggrang agent register --root "$PROJ" --name reviewer --role reviewer >>"$WORK/up.log" 2>&1

# ---- Xvfb + the app -------------------------------------------------------------------------

DNUM=""
for n in $(shuf -i 150-250 -n 30); do
  [ -e "/tmp/.X11-unix/X$n" ] || [ -e "/tmp/.X$n-lock" ] || { DNUM=$n; break; }
done
[ -n "$DNUM" ] || { say "no free X display"; exit 1; }
Xvfb ":$DNUM" -screen 0 1440x900x24 -nolisten tcp >"$WORK/xvfb.log" 2>&1 &
XVFB_PID=$!
sleep 1
PORT=$(( 8900 + DNUM % 100 ))

start_app() {
  (cd "$APP_DIR" && XDG_DATA_HOME="$WORK/data" DISPLAY=":$DNUM" GDK_BACKEND=x11 \
     exec setsid nsh run --port "$PORT" >>"$WORK/app.log" 2>&1 </dev/null) &
  APP_PID=$!
}

# Flow 14 quits the app (Ctrl+Q, then TERM by saved PID if it is still up) and starts it again.
RELAUNCH="$WORK/relaunch.sh"
printf 'WORK=%q\nDNUM=%q\nAPP_DIR=%q\nPORT=%q\n' "$WORK" "$DNUM" "$APP_DIR" "$PORT" >"$WORK/relaunch.env"
cat >"$RELAUNCH" <<'EOF'
#!/usr/bin/env bash
. "$(dirname "$0")/relaunch.env"
pid="$(cat "$WORK/app.pid")"
kill -0 "$pid" 2>/dev/null || { echo "the app is not running" >&2; exit 1; }
DISPLAY=":$DNUM" xdotool key ctrl+q 2>/dev/null
for _ in $(seq 1 10); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
kill -TERM -- "-$pid" 2>/dev/null
for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
kill -KILL -- "-$pid" 2>/dev/null
cd "$APP_DIR" || exit 1
XDG_DATA_HOME="$WORK/data" DISPLAY=":$DNUM" GDK_BACKEND=x11 \
  setsid nsh run --port "$PORT" >>"$WORK/app.log" 2>&1 </dev/null &
echo $! >"$WORK/app.pid"
EOF
chmod +x "$RELAUNCH"

say "starting the app from $APP_DIR on :$DNUM (the first build can take minutes)"
start_app
echo "$APP_PID" >"$WORK/app.pid"

# ---- flows ----------------------------------------------------------------------------------

HOSTV="$(jonggrang --version 2>/dev/null | head -1)"
if [ "$APP_FROM" = "live checkout" ]; then
  APPV="$(git -C "$REPO" rev-parse --short HEAD) ($(git -C "$REPO" status --porcelain -- app | wc -l) uncommitted file(s) under app/ in the checkout)"
else
  APPV="$APP_FROM ($APP_DIR)"
fi
ARGS="$(python3 -I - "$NAME" "$PROJ" "$OUT" "$DNUM" "$WORK" "$RELAUNCH" "$STAMP" "$HOSTV" "$APPV" "$ONLY" "$MINUTES" "$IDLE" <<'PY'
import json, sys
name, proj, out, dnum, work, relaunch, stamp, hostv, appv, only, minutes, idle = sys.argv[1:13]
print(json.dumps({
    "name": name, "session": name, "project": proj, "out": out, "display": f":{dnum}",
    "data": f"{work}/data", "relaunch": relaunch, "work": work,
    "minutes": int(minutes), "idle": idle == "1",
    "only": [1] + [int(x) for x in only.split(",") if x.strip()] if only else [],
    "meta": {"stamp": stamp, "table": [
        ("Host", hostv), ("App", appv), ("Project", f"`{name}` (throwaway, {proj})"),
        ("Team", "lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane"),
        ("Screen", f"Xvfb :{dnum} 1440x900, app window 1280x800"),
    ]},
}))
PY
)"
if [ "$ROBUST" = 1 ]; then
  say "robust run: ${MINUTES}-minute soak$([ "$IDLE" = 1 ] && echo ' (idle, no recovery checks)')"
  python3 -I "$HERE/robust.py" "$ARGS"
else
  python3 -I "$HERE/e2e.py" "$ARGS"
fi
RC=$?
cp "$WORK/app.log" "$OUT/app.log" 2>/dev/null
exit "$RC"
