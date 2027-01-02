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
# One run at a time: a global lock (E2E_LOCK, default $XDG_RUNTIME_DIR/jonggrang-e2e.lock) is
# taken before anything else and held through teardown; a second run exits with an error, or
# waits with --wait. At teardown only the config files this run changed are restored (see
# restore_cfg), never the whole folder, and never stdio-machines.json.
#
# Usage: scripts/e2e-real/run.sh [--keep] [--only 1,2,5] [--frozen] [--wait]
#        scripts/e2e-real/run.sh --robust [--minutes N] [--idle] [--keep] [--wait]
#   --keep       leave the throwaway project folder (the team is still stopped)
#   --only LIST  run only these flows (flow 1 always runs: the others need the app open)
#   --frozen     run a frozen copy of HEAD's app/ + bridge/ (default with --robust)
#   --robust     robustness run (robust.py): operator-kill and sleep/wake recovery, team restart,
#                then a soak sampled every minute; report in design/stable/soak/<stamp>/
#   --minutes N  soak length (default 60)
#   --idle       soak with no prompts and skip the recovery checks (an idle control run)
#   --wait       if another run holds the lock, wait for it instead of exiting with code 3
#   --driver PY  run this python driver in place of e2e.py (same JSON argument; it may import
#                e2e.py's Run for flow 1), e.g. design/stable/send-scroll/sendscroll.py
# Env: E2E_BASE (where the throwaway project goes, default $TMPDIR or /tmp),
#      E2E_APP_DIR (the app to run, default <repo>/app, or the frozen copy), E2E_OUT (output
#      folder), E2E_FROZEN_DIR (where the frozen copy lives, default ~/.cache/jg-e2e/frozen),
#      E2E_LOCK (the lock file), E2E_WORKERS (up --workers, default claude:haiku),
#      E2E_STORAGE (a storage.json to start the app with, e.g. '{"jonggrang.scrollTrace":"1"}'), ROBUST_RSS_FAIL_PCT_H / ROBUST_RSS_WARN_PCT_H / ROBUST_RECOVERY_S / ROBUST_SLEEP_S.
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
WAIT=0
DRIVER=""
WORKERS="${E2E_WORKERS:-claude:haiku}"
ARGS_GIVEN="$*"

while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1 ;;
    --only) ONLY="$2"; shift ;;
    --frozen) FROZEN=1 ;;
    --robust) ROBUST=1; FROZEN=1 ;;
    --minutes) MINUTES="$2"; shift
      case "$MINUTES" in ''|*[!0-9]*) echo "--minutes needs a whole number" >&2; exit 2 ;; esac ;;
    --idle) IDLE=1 ;;
    --wait) WAIT=1 ;;
    --driver) DRIVER="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift ;;
    -h|--help) sed -n '2,33p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ "$ROBUST" = 0 ] && { [ "$IDLE" = 1 ] || [ "$MINUTES" != 60 ]; }; then
  echo "--minutes and --idle go with --robust" >&2; exit 2
fi

# ---- one run at a time ----------------------------------------------------------------------
# Every run backs up and restores ~/.config/jonggrang-desktop (and --frozen rewrites the frozen
# copy), so two overlapping runs restore each other's stale state. fd 9 holds the lock until this
# shell exits, i.e. after teardown. Long-lived children (Xvfb, the app, jonggrang up's session,
# the python drivers) get `9>&-` so a process that outlives the run cannot keep the lock.
LOCK="${E2E_LOCK:-${XDG_RUNTIME_DIR:-$HOME/.cache}/jonggrang-e2e.lock}"
mkdir -p "$(dirname "$LOCK")"
exec 9>>"$LOCK" || { echo "cannot open the lock file $LOCK" >&2; exit 2; }
if ! flock -n 9; then
  holder="$(cat "$LOCK.owner" 2>/dev/null)"
  if [ "$WAIT" = 1 ]; then
    printf '[e2e %s] another e2e-real run holds %s (%s); waiting for it to finish\n' \
      "$(date +%H:%M:%S)" "$LOCK" "${holder:-owner unknown}"
    flock 9 || { echo "flock failed on $LOCK" >&2; exit 2; }
  else
    echo "another scripts/e2e-real run is in progress (${holder:-owner unknown}; lock $LOCK)." >&2
    echo "Only one run at a time: both back up and restore ~/.config/jonggrang-desktop." >&2
    echo "Wait for it to finish, or pass --wait to queue behind it." >&2
    exit 3
  fi
fi
echo "pid $$ started $(date '+%F %T'), args: ${ARGS_GIVEN:-none}" >"$LOCK.owner"
RUN_START_FILE="$(mktemp "${TMPDIR:-/tmp}/jg-e2e-start.XXXXXX")"  # mtime = run start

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
XVFB_PID="" APP_PID="" TEAM_UP=0 CFG_SAVED=0 CFG_KEEP_BACKUP=0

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
    jonggrang down --root "$PROJ" --yes >>"$TEARDOWN_LOG" 2>&1 9>&- \
      && echo "- team stopped (jonggrang down)" >>"$TEARDOWN_LOG.md" \
      || echo "- **jonggrang down failed**: see the run's console" >>"$TEARDOWN_LOG.md"
    jonggrang projects forget "$PROJ" >>"$TEARDOWN_LOG" 2>&1 9>&- \
      && echo "- project record forgotten" >>"$TEARDOWN_LOG.md"
  fi
  if [ "$CFG_SAVED" = 1 ]; then restore_cfg; fi
  if [ "$KEEP" = 0 ] && [ -d "$PROJ" ]; then rm -rf "$PROJ"; fi
  if [ -f "$OUT/report.md" ]; then
    { echo; echo "## Teardown"; echo; cat "$TEARDOWN_LOG.md" 2>/dev/null
      echo "- candi session \`$NAME\` is left for the lead to stop (\`jonggrang runtime session stop $NAME\`)"; } >>"$OUT/report.md"
  fi
  [ "$KEEP" = 0 ] && rm -rf "$WORK/data"
  [ "$KEEP" = 0 ] && [ "$CFG_KEEP_BACKUP" = 0 ] && rm -rf "$WORK/cfg-backup"
  rm -f "$RUN_START_FILE" "$LOCK.owner"
  say "report: $OUT/report.md"
  say "SESSION TO STOP (lead): $NAME"
  exit "$rc"
}
# Restore ~/.config/jonggrang-desktop file by file, never the whole folder: the user, the lead or
# another tool may have changed it during the run, and that newer state must win. A file is put
# back only when its sha differs from the backup's AND it was written after the run started (so
# this run's app may have written it). stdio-machines.json is never put back over a changed file:
# it is logged and the backup kept. A file removed during the run is put back; a new file is
# left and logged.
restore_cfg() {
  local f base cur want n_ok=0 n_rest=0 n_left=0
  local bdir="$WORK/cfg-backup/jonggrang-desktop"
  say "restoring ~/.config/jonggrang-desktop (only files this run changed)"
  mkdir -p "$CFG"
  while read -r want f; do
    f="${f#\*}"   # sha256sum's binary marker
    base="$CFG/$f"
    if [ ! -e "$base" ]; then
      if [ "$f" = stdio-machines.json ]; then
        echo "- config: \`$f\` was removed during the run; NOT put back (backup kept: $bdir/$f)" >>"$TEARDOWN_LOG.md"
        n_left=$((n_left+1)); CFG_KEEP_BACKUP=1
      else
        cp -a "$bdir/$f" "$base" && echo "- config: \`$f\` was removed during the run; put back" >>"$TEARDOWN_LOG.md"
        n_rest=$((n_rest+1))
      fi
      continue
    fi
    cur="$(sha256sum -- "$base" | cut -d' ' -f1)"
    if [ "$cur" = "$want" ]; then n_ok=$((n_ok+1)); continue; fi
    if [ "$f" = stdio-machines.json ]; then
      echo "- config: \`$f\` changed during the run; NOT restored (never over a newer file). Backup: $bdir/$f" >>"$TEARDOWN_LOG.md"
      n_left=$((n_left+1)); CFG_KEEP_BACKUP=1
    elif [ "$base" -nt "$RUN_START_FILE" ]; then
      cp -a "$bdir/$f" "$base.jg-e2e-tmp" && mv -f "$base.jg-e2e-tmp" "$base" \
        && echo "- config: \`$f\` written during the run; restored from the backup" >>"$TEARDOWN_LOG.md"
      n_rest=$((n_rest+1))
    else
      echo "- config: \`$f\` differs but was not written during the run (older mtime); left as is. Backup: $bdir/$f" >>"$TEARDOWN_LOG.md"
      n_left=$((n_left+1)); CFG_KEEP_BACKUP=1
    fi
  done <"$WORK/cfg.sha256"
  for base in "$CFG"/*; do
    [ -f "$base" ] || continue
    f="${base##*/}"
    grep -q "  \*\?$f\$" "$WORK/cfg.sha256" 2>/dev/null || {
      echo "- config: \`$f\` is new since the backup; left as is" >>"$TEARDOWN_LOG.md"; }
  done
  echo "- ~/.config/jonggrang-desktop: $n_ok unchanged, $n_rest restored, $n_left left as is" >>"$TEARDOWN_LOG.md"
  say "config: $n_ok unchanged, $n_rest restored, $n_left left as is (details in the report's Teardown)"
  grep '^- config:' "$TEARDOWN_LOG.md" | sed 's/^/[e2e]   /'
}

trap teardown EXIT
trap 'exit 130' INT TERM

# ---- config backup (protocol: only XDG_DATA_HOME is isolated) -------------------------------

if [ -d "$CFG" ]; then
  mkdir -p "$WORK/cfg-backup"
  cp -a "$CFG" "$WORK/cfg-backup/" \
    && (cd "$WORK/cfg-backup/jonggrang-desktop" && find . -maxdepth 1 -type f -printf '%P\0' \
          | xargs -0 -r sha256sum -- >"$WORK/cfg.sha256") && CFG_SAVED=1
fi
mkdir -p "$WORK/data/dev.jonggrang.app"
# --robust: the app prints a [jg-diag] line a minute (app/src/store/diag.ts) when this Storage key
# is set before launch.
[ "$ROBUST" = 1 ] && echo '{"jonggrang.diag":"60"}' >"$WORK/data/dev.jonggrang.app/storage.json"
[ -n "${E2E_STORAGE:-}" ] && printf '%s\n' "$E2E_STORAGE" >"$WORK/data/dev.jonggrang.app/storage.json"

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

say "starting the team (haiku lead + workers $WORKERS, --ask)"
TEAM_UP=1
if ! jonggrang up --root "$PROJ" -s "$NAME" --lead claude:haiku --workers "$WORKERS" --ask \
    --no-files --no-git --no-interactive >"$WORK/up.log" 2>&1 9>&-; then
  say "jonggrang up failed:"; tail -20 "$WORK/up.log"; exit 1
fi
# A reviewer with no pane: a task whose gate passes then waits in `approval`, and the app
# approves it (flow 10). Nothing answers as this reviewer.
jonggrang agent register --root "$PROJ" --name reviewer --role reviewer >>"$WORK/up.log" 2>&1 9>&-

# ---- Xvfb + the app -------------------------------------------------------------------------

DNUM=""
for n in $(shuf -i 150-250 -n 30); do
  [ -e "/tmp/.X11-unix/X$n" ] || [ -e "/tmp/.X$n-lock" ] || { DNUM=$n; break; }
done
[ -n "$DNUM" ] || { say "no free X display"; exit 1; }
Xvfb ":$DNUM" -screen 0 1440x900x24 -nolisten tcp >"$WORK/xvfb.log" 2>&1 9>&- &
XVFB_PID=$!
sleep 1
PORT=$(( 8900 + DNUM % 100 ))

start_app() {
  (cd "$APP_DIR" && XDG_DATA_HOME="$WORK/data" DISPLAY=":$DNUM" GDK_BACKEND=x11 \
     exec setsid nsh run --port "$PORT" >>"$WORK/app.log" 2>&1 </dev/null 9>&-) &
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
import json, os, sys
name, proj, out, dnum, work, relaunch, stamp, hostv, appv, only, minutes, idle = sys.argv[1:13]
print(json.dumps({
    "name": name, "session": name, "project": proj, "out": out, "display": f":{dnum}",
    "data": f"{work}/data", "relaunch": relaunch, "work": work,
    "minutes": int(minutes), "idle": idle == "1",
    "only": [1] + [int(x) for x in only.split(",") if x.strip()] if only else [],
    "meta": {"stamp": stamp, "table": [
        ("Host", hostv), ("App", appv), ("Project", f"`{name}` (throwaway, {proj})"),
        ("Team", f"lead claude:haiku, workers {os.environ.get('E2E_WORKERS', 'claude:haiku')} (`up --ask`), reviewer registered with no pane"),
        ("Screen", f"Xvfb :{dnum} 1440x900, app window 1280x800"),
    ]},
}))
PY
)"
if [ -n "$DRIVER" ]; then
  say "driver $DRIVER"
  python3 -I "$DRIVER" "$ARGS" 9>&-
elif [ "$ROBUST" = 1 ]; then
  say "robust run: ${MINUTES}-minute soak$([ "$IDLE" = 1 ] && echo ' (idle, no recovery checks)')"
  python3 -I "$HERE/robust.py" "$ARGS" 9>&-
else
  python3 -I "$HERE/e2e.py" "$ARGS" 9>&-
fi
RC=$?
cp "$WORK/app.log" "$OUT/app.log" 2>/dev/null
exit "$RC"
