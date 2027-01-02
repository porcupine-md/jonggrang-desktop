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
  ignored). `pane_read` echoes its arguments as JSON (in SGR colours and
  padded with spaces when `ansi`); like candi before 0.54, a plain-text
  scrollback read (no `screen`, no `ansi`) counts as a wheel-scroll
  harvest of an idle agent, listed by the `scrolls` tool (with `v053`).

- `v052`: a 0.52 host (implies `v051`): when the client offers
  `capabilities.experimental["jonggrang/events"]` the initialize reply
  advertises push and `jonggrang/pane` streams; every tools/call runs on a
  thread (concurrent); `events_wait {timeout}` waits up to `timeout` s
  (ended early by `notifications/cancelled`); `events/subscribe` answers
  `{subscription, cursor: "c1"}` (`reset: true` for cursor `stale`) and
  then pushes one `task.done` event (cursor `c2`); `pane/subscribe {pane}`
  answers `{stream, pane}` and streams a snapshot, data `hi` and exit
  (pane `early`: the snapshot comes before the reply); `state` answers
  `{cancelled, unsubscribed}`; `task_list` answers `[]`.

- `v0531`: a 0.53.1 host (implies `v053`): `ping` says 0.53.1 and
  `pane_write` takes utf8 data byte-exact (only empty data is refused).

- `v054`: a 0.54 host (implies `v0531`): `ping` says 0.54.0 and
  `pane_open_shell` echoes `name` in its reply. Without `v054`, a
  `pane_open_shell` given `name` is refused (`invalid_args`), so a test
  can tell the bridge never sends it to an older host.
- `startup`: like a 0.54 `jonggrang mcp --operator` that cannot start:
  a human line, a `hint:` line and the `{"jonggrang_error": …}` line on
  stderr, exit 82 (`not_running`).

- `v053`: a 0.53 host (implies `v052`): every error result carries the
  stable `data.code` besides the finer `jonggrang.code`, JSON-RPC errors
  carry `error.data.code`; lists and answers `ping` ({server_time_ms,
  version}), `pane_open_shell` (owned pane `w1:p7`, echoing cwd/command),
  `pane_write` (records `{pane, data, encoding, text}`, `text` decoded,
  read back with `writes`; whitespace-only utf8 data is refused like
  jg-mcp 0.53.0, API_GAPS #51)
  and `pane_resize` (only `w1:p7`; other panes refused); pushes a
  `project.opened` event and a `pane.process` `exited` event with no
  `exit_code` after the `task.done` of `events/subscribe`.

Tools: `echo` (returns its arguments), `slow` (sleeps `ms`, answered on a
thread so later requests overtake it), `fail` (isError with a code),
`die` (exits 3 at once), `pid` (this process id), `argv` (its
arguments as a JSON list), `events_wait`
(an empty page with this process id in the cursor).
"""
import base64
import json
import os
import sys
import threading
import time

args = " ".join(sys.argv[1:])
V054 = "v054" in args
V0531 = "v0531" in args or V054
V053 = "v053" in args or V0531
V052 = "v052" in args or V053
V051 = "v051" in args or V052
V050 = "v050" in args or V051
V050_TOOLS = ["agent_transcript", "agent_prompt_list", "agent_prompt_cancel",
              "agent_prompt_send_now", "agent_interrupt", "harness_status"]
QUEUE = []
lock = threading.Lock()
CANCELLED = []
UNSUB = []
WAITS = {}
PUSH = False
NSTREAM = [0]
WRITES = []
# pane_read calls that made the (pre-0.54) candi wheel-scroll an idle
# full-screen agent to harvest its history: every plain-text scrollback read.
SCROLLS = []
# The stable data.code of each finer jonggrang.code (0.53 host_code).
HOST_CODE = {"unknown_tool": "not_found", "project_not_found": "not_found",
             "no_board": "not_found", "out_of_scope": "refused",
             "project_ambiguous": "invalid_args", "bad_argument": "invalid_args",
             "invalid": "invalid_args", "rate_limited": "busy", "failed": "internal"}


def out(msg):
    with lock:
        sys.stdout.write(json.dumps(msg) + "\n")
        sys.stdout.flush()


def text(id_, t, error=False, code=None):
    r = {"content": [{"type": "text", "text": t}], "isError": error}
    if code:
        r["jonggrang"] = {"code": code}
        if V053:
            r["data"] = {"code": HOST_CODE.get(code, code)}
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
if "startup" in args:
    sys.stderr.write("jonggrang: operator: candi is not running in session main\n")
    sys.stderr.write("hint: start it with `jonggrang up`\n")
    sys.stderr.write(json.dumps({"jonggrang_error": {
        "code": "not_running", "message": "candi is not running in session main",
        "hint": "start it with `jonggrang up`"}}) + "\n")
    sys.exit(82)
if "noise" in args:
    sys.stdout.write("Welcome to the box!\n")
    sys.stdout.flush()

for line in sys.stdin:
    try:
        m = json.loads(line)
    except ValueError:
        continue
    method, id_, p = m.get("method"), m.get("id"), m.get("params") or {}
    if method == "notifications/cancelled":
        rid = p.get("requestId")
        CANCELLED.append(rid)
        ev = WAITS.get(rid)
        if ev:
            ev.set()
        continue
    if id_ is None:
        continue
    if method == "initialize":
        r = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}},
             "serverInfo": {"name": "fake", "version": "0"}}
        offered = (p.get("capabilities") or {}).get("experimental") or {}
        if V052:
            exp = {"jonggrang/pane": {"stream": True}}
            if "jonggrang/events" in offered:
                PUSH = True
                exp["jonggrang/events"] = {"push": True}
            r["capabilities"]["experimental"] = exp
        if "nogrant" not in args:
            r["jonggrang"] = {"mode": "control", "session": "s", "projects": []}
        out({"jsonrpc": "2.0", "id": id_, "result": r})
    elif V052 and method == "events/subscribe" and PUSH:
        sub = p.get("subscription") or "s1"
        r = {"subscription": sub, "cursor": "c1"}
        if p.get("cursor") == "stale":
            r["reset"] = True
        out({"jsonrpc": "2.0", "id": id_, "result": r})

        def push(sub=sub, proj=p.get("project")):
            time.sleep(0.05)
            out({"jsonrpc": "2.0", "method": "notifications/jonggrang/events",
                 "params": {"subscription": sub, "cursor": "c2",
                            "events": [{"kind": "task.done", "project": proj or "/p",
                                        "seq": 7, "at": 1, "task": "t1"}]}})
            if V053:
                out({"jsonrpc": "2.0", "method": "notifications/jonggrang/events",
                     "params": {"subscription": sub, "cursor": "c3",
                                "events": [{"kind": "project.opened", "project": "/p",
                                            "session": "jg-p", "workspace": "w2"},
                                           {"kind": "pane.process", "pane": "w1:p7",
                                            "state": "exited", "program": "cargo"}]}})
        threading.Thread(target=push, daemon=True).start()
    elif V052 and method == "events/unsubscribe":
        UNSUB.append(p.get("subscription"))
        out({"jsonrpc": "2.0", "id": id_, "result": {}})
    elif V052 and method == "pane/subscribe":
        NSTREAM[0] += 1
        sid, pane = "p%d" % NSTREAM[0], p.get("pane")
        snap = {"jsonrpc": "2.0", "method": "pane/output",
                "params": {"stream": sid, "pane": pane, "kind": "snapshot",
                           "snapshot": {"cols": 80, "rows": 24, "alternate_screen": False,
                                        "scrollback": "", "screen": "$ "}}}
        if pane == "early":
            out(snap)
        out({"jsonrpc": "2.0", "id": id_, "result": {"stream": sid, "pane": pane}})
        if pane != "early":
            out(snap)
        out({"jsonrpc": "2.0", "method": "pane/output",
             "params": {"stream": sid, "pane": pane, "kind": "data", "b64": "aGk="}})
        out({"jsonrpc": "2.0", "method": "pane/output",
             "params": {"stream": sid, "pane": pane, "kind": "exit", "code": 0}})
    elif V052 and method == "tools/call" and (p.get("name") in ("events_wait", "state", "task_list")):
        name, a = p.get("name"), p.get("arguments") or {}
        if name == "state":
            text(id_, json.dumps({"cancelled": CANCELLED, "unsubscribed": UNSUB}))
        elif name == "task_list":
            text(id_, "[]")
        else:
            ev = threading.Event()
            WAITS[id_] = ev

            def wait(i=id_, ev=ev, t=a.get("timeout", 0)):
                if not ev.wait(t):
                    text(i, json.dumps({"cursor": "c%d" % os.getpid(), "events": []}))
            threading.Thread(target=wait, daemon=True).start()
    elif V053 and method == "tools/call" and p.get("name") in (
            "ping", "pane_open_shell", "pane_write", "pane_resize", "writes", "scrolls"):
        name, a = p.get("name"), p.get("arguments") or {}
        if name == "ping":
            text(id_, json.dumps({"server_time_ms": 1767225600000,
                                  "version": "0.54.0" if V054 else "0.53.1" if V0531 else "0.53.0"}))
        elif name == "pane_open_shell" and "name" in a and not V054:
            text(id_, "pane_open_shell: unknown argument `name`", True, "bad_argument")
        elif name == "pane_open_shell":
            text(id_, json.dumps({"pane": "w1:p7", "qualified_id": "s/w1:p7", "session": "s",
                                  "tab": "w1:t3", "cwd": a.get("cwd") or "/p", "owned": True,
                                  "name": a.get("name") if V054 else None, "args": a}))
        elif name == "pane_write":
            enc = a.get("encoding", "base64")
            data = a.get("data") or ""
            # Like jg-mcp 0.53.0 (API_GAPS #51): utf8 data is trimmed before the
            # emptiness check, so a lone "\r" is refused. 0.53.1 takes it as is.
            if enc == "utf8" and not (data if V0531 else data.strip()):
                text(id_, "pane_write: missing required argument `data`", True, "bad_argument")
            else:
                raw = base64.b64decode(data).decode("utf-8", "replace") if enc == "base64" else data
                WRITES.append({"pane": a.get("pane"), "data": data, "encoding": enc, "text": raw})
                text(id_, "written")
        elif name == "pane_resize":
            if a.get("pane") not in ("w1:p7", "s/w1:p7"):
                text(id_, "refused: pane %s is shared with the local UI" % a.get("pane"), True, "refused")
            else:
                text(id_, json.dumps({"pane": a["pane"], "cols": a["cols"], "rows": a["rows"]}))
        elif name == "scrolls":
            text(id_, json.dumps(SCROLLS))
        else:
            text(id_, json.dumps(WRITES))
    elif method == "ping":
        out({"jsonrpc": "2.0", "id": id_, "result": {}})
    elif method == "tools/list":
        names = ["echo", "slow", "fail", "die", "pid", "argv", "events_wait", "task_add",
                 "agent_prompt", "host_info"]
        if V050:
            names += V050_TOOLS
        names += ["pane_list", "pane_read"]
        if V053:
            names += ["ping", "pane_open_shell", "pane_write", "pane_resize"]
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
            h = {"host": "fake", "version": "0.53.1" if V0531 else "0.53.0" if V053 else "0.50.0" if V050 else "0.49.0",
                 "os": "linux", "arch": "x86_64"}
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
            # Like candi before 0.54: a plain-text scrollback read (no screen,
            # no ansi) of the idle pi in w1:p1 scrolls it up and back down.
            if not a.get("screen") and not a.get("ansi"):
                SCROLLS.append(a)
            if a.get("ansi"):
                text(id_, "\x1b[1;32m" + json.dumps(a) + "\x1b[0m   ")
            else:
                text(id_, json.dumps(a))
        elif name == "events_wait":
            text(id_, json.dumps({"cursor": "c%d" % os.getpid(), "events": []}))
        else:
            text(id_, "unknown tool: %s" % name, True, "unknown_tool")
    else:
        e = {"code": -32601, "message": "method not found"}
        if V053:
            e["data"] = {"code": "not_found"}
        out({"jsonrpc": "2.0", "id": id_, "error": e})
