#!/usr/bin/env python3
"""A fake `jonggrang mcp --operator` for the stdio transport tests.

It also stands in for `ssh`: the behaviour comes from words in its
arguments (the ssh target), so one script covers every case:

- `hostkey` / `denied` / `noroute`: print ssh's message, exit 255
- `missing`: exit 127 like `sh: exec: jonggrang: not found`
- `old`: clap's error for a jonggrang without `--operator`, exit 2
- `noise`: print a non-JSON line on stdout first (a chatty login shell)
- `nogrant`: no `jonggrang` block in the initialize result

Tools: `echo` (returns its arguments), `slow` (sleeps `ms`, answered on a
thread so later requests overtake it), `fail` (isError with a code),
`die` (exits 3 at once), `pid` (this process id), `argv` (its
arguments as a JSON list), `events_wait`
(an empty page with this process id in the cursor).
"""
import json
import os
import sys
import threading
import time

args = " ".join(sys.argv[1:])
lock = threading.Lock()


def out(msg):
    with lock:
        sys.stdout.write(json.dumps(msg) + "\n")
        sys.stdout.flush()


def text(id_, t, error=False, code=None):
    r = {"content": [{"type": "text", "text": t}], "isError": error}
    if code:
        r["jonggrang"] = {"code": code}
    out({"jsonrpc": "2.0", "id": id_, "result": r})


if "hostkey" in args:
    sys.stderr.write("Host key verification failed.\n")
    sys.exit(255)
if "denied" in args:
    sys.stderr.write("me@denied: Permission denied (publickey).\n")
    sys.exit(255)
if "noroute" in args:
    sys.stderr.write("ssh: connect to host noroute port 22: No route to host\n")
    sys.exit(255)
if "missing" in args:
    sys.stderr.write("sh: 1: exec: /home/me/.local/bin/jonggrang: not found\n")
    sys.exit(127)
if "old" in args:
    sys.stderr.write("error: unexpected argument '--operator' found\n\nUsage: jonggrang mcp [OPTIONS]\n")
    sys.exit(2)
if "noise" in args:
    sys.stdout.write("Welcome to the box!\n")
    sys.stdout.flush()

for line in sys.stdin:
    try:
        m = json.loads(line)
    except ValueError:
        continue
    method, id_, p = m.get("method"), m.get("id"), m.get("params") or {}
    if id_ is None:
        continue
    if method == "initialize":
        r = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}},
             "serverInfo": {"name": "fake", "version": "0"}}
        if "nogrant" not in args:
            r["jonggrang"] = {"mode": "control", "session": "s", "projects": []}
        out({"jsonrpc": "2.0", "id": id_, "result": r})
    elif method == "ping":
        out({"jsonrpc": "2.0", "id": id_, "result": {}})
    elif method == "tools/list":
        out({"jsonrpc": "2.0", "id": id_, "result": {"tools": [
            {"name": n} for n in ["echo", "slow", "fail", "die", "pid", "argv", "events_wait", "task_add"]]}})
    elif method == "tools/call":
        name, a = p.get("name"), p.get("arguments") or {}
        if name == "echo":
            text(id_, json.dumps(a))
        elif name == "slow":
            def later(i=id_, ms=a.get("ms", 200)):
                time.sleep(ms / 1000)
                text(i, "slow done")
            threading.Thread(target=later, daemon=True).start()
        elif name == "fail":
            text(id_, "no such project", True, "project_not_found")
        elif name == "die":
            sys.stderr.write("fake operator: told to die\n")
            sys.stderr.flush()
            os._exit(3)
        elif name == "pid":
            text(id_, str(os.getpid()))
        elif name == "argv":
            text(id_, json.dumps(sys.argv[1:]))
        elif name == "events_wait":
            text(id_, json.dumps({"cursor": "c%d" % os.getpid(), "events": []}))
        else:
            text(id_, "unknown tool: %s" % name, True, "unknown_tool")
    else:
        out({"jsonrpc": "2.0", "id": id_, "error": {"code": -32601, "message": "method not found"}})
