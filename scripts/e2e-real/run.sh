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
# Usage: scripts/e2e-real/run.sh [--keep] [--only 1,2,5]
#   --keep       leave the throwaway project folder (the team is still stopped)
#   --only LIST  run only these flows (flow 1 always runs: the others need the app open)
# Env: E2E_BASE (where the throwaway project goes, default $TMPDIR or /tmp),
#      E2E_APP_DIR (the app to run, default <repo>/app), E2E_OUT (output folder).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
APP_DIR="${E2E_APP_DIR:-$REPO/app}"
STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="jge2e-${STAMP#20}-$RANDOM"
BASE="${E2E_BASE:-${TMPDIR:-/tmp}}"
WORK="$(mktemp -d "$BASE/jg-e2e-work.XXXXXX")"
PROJ="$BASE/$NAME"
OUT="${E2E_OUT:-$REPO/design/stable/e2e-$STAMP}"
CFG="$HOME/.config/jonggrang-desktop"
KEEP=0
ONLY=""

while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1 ;;
    --only) ONLY="$2"; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '[e2e %s] %s\n' "$(date +%H:%M:%S)" "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "missing: $1" >&2; exit 2; }; }
for t in jonggrang nsh Xvfb xdotool import python3 git sha256sum claude; do need "$t"; done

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
mkdir -p "$WORK/data"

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
APPV="$(git -C "$REPO" rev-parse --short HEAD) ($(git -C "$REPO" status --porcelain -- app | wc -l) uncommitted file(s) under app/ in the checkout)"
ARGS="$(python3 -I - "$NAME" "$PROJ" "$OUT" "$DNUM" "$WORK" "$RELAUNCH" "$STAMP" "$HOSTV" "$APPV" "$ONLY" <<'PY'
import json, sys
name, proj, out, dnum, work, relaunch, stamp, hostv, appv, only = sys.argv[1:11]
print(json.dumps({
    "name": name, "session": name, "project": proj, "out": out, "display": f":{dnum}",
    "data": f"{work}/data", "relaunch": relaunch,
    "only": [1] + [int(x) for x in only.split(",") if x.strip()] if only else [],
    "meta": {"stamp": stamp, "table": [
        ("Host", hostv), ("App", appv), ("Project", f"`{name}` (throwaway, {proj})"),
        ("Team", "lead claude:haiku, worker-1 claude:haiku (`up --ask`), reviewer registered with no pane"),
        ("Screen", f"Xvfb :{dnum} 1440x900, app window 1280x800"),
    ]},
}))
PY
)"
python3 -I "$HERE/e2e.py" "$ARGS"
RC=$?
cp "$WORK/app.log" "$OUT/app.log" 2>/dev/null
exit "$RC"
