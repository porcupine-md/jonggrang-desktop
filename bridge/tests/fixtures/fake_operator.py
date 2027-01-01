#!/usr/bin/env python3
"""A fake `jonggrang mcp --operator` for the stdio transport tests.

It also stands in for `ssh`: the behaviour comes from words in its
arguments (the ssh target), so one script covers every case:

- `hostkey` / `denied` / `noroute`: print ssh's message, exit 255
- `missing`: exit 127 like `sh: exec: jonggrang: not found`
- `old`: clap's error for a jonggrang without `--operator`, exit 2
- `noise`: print a non-JSON line on stdout first (a chatty login shell)
- `nogrant`: no `jonggrang` block in the initialize result
- `v050`: also list and answer the 0.50 agent tools (`agent_transcript`,
  `agent_prompt` with queue, `agent_prompt_list` / `_cancel` / `_send_now`,
  `agent_interrupt`, `harness_status`, `host_info` with `path`); without it
  the fake is a 0.49 host and answers them `unknown tool`
- `v051`: a 0.51 host (implies `v050`): `pane_list`'s schema in tools/list
  has `all_sessions`; `pane_list {all_sessions}` lists panes of sessions
  `s` (own, bare ids) and `jg-api` (qualified ids), each with `session`
  and `qualified_id`; without `v051`, `pane_list` answers the own
  session's panes in the 0.50 shape (no session fields, extra arguments
  ignored). `pane_read` echoes its arguments as JSON.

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
V051 = "v051" in args
V050 = "v050" in args or V051
V050_TOOLS = ["agent_transcript", "agent_prompt_list", "agent_prompt_cancel",
              "agent_prompt_send_now", "agent_interrupt", "harness_status"]
QUEUE = []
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
        names = ["echo", "slow", "fail", "die", "pid", "argv", "events_wait", "task_add",
                 "agent_prompt", "host_info"]
        if V050:
            names += V050_TOOLS
        names += ["pane_list", "pane_read"]
        tools = [{"name": n} for n in names]
        props = {"workspace": {"type": "string"}}
        if V051:
            for k in ("all_sessions", "session", "project"):
                props[k] = {"type": "string"}
        for t in tools:
            if t["name"] == "pane_list":
                t["inputSchema"] = {"type": "object", "properties": props}
        out({"jsonrpc": "2.0", "id": id_, "result": {"tools": tools}})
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
        elif name == "host_info":
            h = {"host": "fake", "version": "0.50.0" if V050 else "0.49.0", "os": "linux", "arch": "x86_64"}
            if V050:
                h["path"] = "/opt/jonggrang/bin/jonggrang"
                h["harnesses"] = [{"harness": "claude", "installed": True, "logged_in": True}]
            text(id_, json.dumps(h))
        elif name == "agent_prompt":
            if V050 and a.get("queue"):
                QUEUE.append({"id": len(QUEUE) + 1, "agent": a["agent"], "sender": "operator",
                              "body": a["text"], "answer": bool(a.get("answer")),
                              "status": "queued", "position": len(QUEUE) + 1})
                text(id_, json.dumps({"agent": a["agent"], "queued": True,
                                      "queued_id": len(QUEUE), "position": len(QUEUE)}))
            else:
                text(id_, json.dumps({"delivered": True, "via": "typed", "args": a}))
        elif V050 and name == "agent_prompt_list":
            text(id_, json.dumps({"project": a.get("project", "/p"),
                                  "prompts": [q for q in QUEUE if q["status"] == "queued"]}))
        elif V050 and name in ("agent_prompt_cancel", "agent_prompt_send_now"):
            q = next((q for q in QUEUE if q["id"] == a.get("id")), None)
            if q is None:
                text(id_, "no queued prompt %s" % a.get("id"), True, "not_found")
            else:
                if name == "agent_prompt_cancel":
                    q["status"] = "cancelled"
                else:
                    q["now"], q["interrupt"] = True, bool(a.get("interrupt"))
                text(id_, json.dumps(q))
        elif V050 and name == "agent_interrupt":
            text(id_, json.dumps({"agent": a["agent"], "keys": ["esc"], "args": a}))
        elif V050 and name == "agent_transcript":
            events = [
                {"id": "10.0", "kind": "user", "text": "fix the build"},
                {"id": "10.1", "kind": "tool_use", "text": "", "name": "Bash",
                 "input_summary": "cargo test"},
                {"id": "20.0", "kind": "tool_result", "text": "ok", "ok": True, "summary": "12 passed"},
                {"id": "30.0", "kind": "assistant", "text": "Done."},
            ]
            after = a.get("after")
            if after:
                events = [e for e in events if float(e["id"]) > float(after)]
            limit = a.get("limit") or len(events)
            page, more = events[:limit], len(events) > limit
            text(id_, json.dumps({"agent": a["agent"], "harness": "claude", "supported": True,
                                  "events": page, "more": more,
                                  "cursor": page[-1]["id"] if page else (after or "0.0"),
                                  "last_id": page[-1]["id"] if page else None,
                                  "args": a}))
        elif V050 and name == "harness_status":
            text(id_, json.dumps({"harnesses": [
                {"harness": "claude", "installed": True, "path": "/usr/bin/claude",
                 "version": "2.1.0", "logged_in": True, "how": "credentials file", "transcript": True},
                {"harness": "pi", "installed": False, "logged_in": "unknown", "transcript": False}]}))
        elif name == "pane_list":
            own = [{"id": "w1:p1", "workspace": "w1", "kind": "agent", "title": "lead"}]
            if not V051:
                text(id_, json.dumps({"panes": own}))
            else:
                for p_ in own:
                    p_["session"], p_["qualified_id"] = "s", "s/" + p_["id"]
                other = [{"id": "jg-api/w1:p1", "session": "jg-api", "qualified_id": "jg-api/w1:p1",
                          "workspace": "w1", "kind": "agent", "title": "lead"}]
                if a.get("all_sessions") and (a.get("project") or a.get("session")):
                    text(id_, "all_sessions lists every session in scope: not with session or project",
                         True, "invalid")
                elif a.get("all_sessions"):
                    text(id_, json.dumps({"panes": own + other,
                                          "unreachable": [{"session": "gone", "error": "no socket"}]}))
                else:
                    text(id_, json.dumps({"panes": own}))
        elif name == "pane_read":
            text(id_, json.dumps(a))
        elif name == "events_wait":
            text(id_, json.dumps({"cursor": "c%d" % os.getpid(), "events": []}))
        else:
            text(id_, "unknown tool: %s" % name, True, "unknown_tool")
    else:
        out({"jsonrpc": "2.0", "id": id_, "error": {"code": -32601, "message": "method not found"}})
