#!/usr/bin/env bash
# Fails when two tracked paths collide on a case-insensitive filesystem
# (macOS, Windows): either the paths differ only in case, or two TS/JS
# modules do (Kanban.tsx vs kanban.ts: `import "./Kanban"` resolves to
# kanban.ts on macOS and the build breaks). Run from anywhere in the repo.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git ls-files | awk '
  {
    path = $0
    key = tolower(path)
    if (key in seen && seen[key] != path) {
      printf "case collision: %s <-> %s\n", seen[key], path; bad = 1
    }
    seen[key] = path
    # Module specifier: the path without a TS/JS extension.
    mod = path
    sub(/\.(d\.ts|tsx|ts|jsx|js|mjs|cjs)$/, "", mod)
    if (mod != path) {
      mkey = tolower(mod)
      if (mkey in mods && mods[mkey] != mod) {
        printf "module case collision: %s <-> %s\n", modpath[mkey], path; bad = 1
      }
      mods[mkey] = mod; modpath[mkey] = path
    }
  }
  END { exit bad }
' || { echo "::error::tracked paths collide on a case-insensitive filesystem; rename one" >&2; exit 1; }
echo "path casing ok"
