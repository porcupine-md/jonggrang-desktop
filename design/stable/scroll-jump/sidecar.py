#!/usr/bin/env python3
"""Real-host check for the scroll jump: run next to scripts/e2e-real/run.sh.

    python3 -I design/stable/scroll-jump/sidecar.py <out-dir> [seconds]

Waits for the e2e run's throwaway project (a new $E2E_BASE/jge2e-* folder, default /tmp), then
attaches a candi TUI to its session in tmux (160x45, like a user's terminal), and for `seconds`
(default 180) watches every agent pane's stream (pane/subscribe, which never resizes): its size
(snapshot, then every resize frame) logged once a second, and ESC[2J full repaints counted. Writes sizes.csv, repaints.csv,
tui-*.txt and summary.txt to <out-dir>. The panes must never change size while the app is
connected and prompts go out.
"""
import base64, glob, json, os, select, subprocess, sys, time

OUT = sys.argv[1]
SECS = int(sys.argv[2]) if len(sys.argv) > 2 else 180
BASE = os.environ.get("E2E_BASE", os.environ.get("TMPDIR", "/tmp"))
os.makedirs(OUT, exist_ok=True)
start = time.time()


def log(*a):
    print(time.strftime("%H:%M:%S"), "sidecar:", *a, flush=True)


class Op:
    def __init__(self, session):
        self.n = 0
        self.notes = []
        self.p = subprocess.Popen(["jonggrang", "mcp", "--operator", "--session", session],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "scroll-jump-sidecar", "version": "1"}})
        self.send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def send(self, m):
        self.p.stdin.write(json.dumps(m) + "\n")
        self.p.stdin.flush()

    def rpc(self, method, params):
        self.n += 1
        i = self.n
        self.send({"jsonrpc": "2.0", "id": i, "method": method, "params": params})
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError(f"operator exited during {method}")
            m = json.loads(line)
            if m.get("id") == i:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m["result"]
            if m.get("method"):
                self.notes.append(m)

    def call(self, tool, **args):
        r = self.rpc("tools/call", {"name": tool, "arguments": args})
        t = "".join(c.get("text", "") for c in r.get("content", []))
        if r.get("isError"):
            raise RuntimeError(f"{tool}: {t[:300]}")
        try:
            return json.loads(t)
        except ValueError:
            return t

    def drain(self):
        while select.select([self.p.stdout], [], [], 0)[0]:
            line = self.p.stdout.readline()
            if not line:
                break
            m = json.loads(line)
            if m.get("method"):
                self.notes.append(m)
        n, self.notes = self.notes, []
        return n


# 1. the throwaway project
before = set(glob.glob(f"{BASE}/jge2e-*"))
name = None
while name is None and time.time() - start < 600:
    new = sorted(set(glob.glob(f"{BASE}/jge2e-*")) - before)
    if new:
        name = os.path.basename(new[0])
    time.sleep(1)
if not name:
    sys.exit("no e2e project appeared")
log("project/session", name)

# 2. its team's agent panes
op = None
agents = []
while time.time() - start < 900:
    try:
        op = op or Op(name)
        agents = [p for p in op.call("pane_list").get("panes", []) if p.get("kind") == "agent"]
        if agents:
            break
    except Exception as e:  # session not up yet
        log("waiting:", e)
        op = None
    time.sleep(2)
log("agent panes", [p["id"] for p in agents])

# 3. a candi TUI attached to that session, at a user's terminal size
tmux = f"sj-{name}"[:40]
subprocess.run(["tmux", "new-session", "-d", "-s", tmux, "-x", "160", "-y", "45", f"jonggrang attach --session {name}"], check=True)
time.sleep(4)


def tui(tag):
    t = subprocess.run(["tmux", "capture-pane", "-p", "-t", tmux], capture_output=True, text=True).stdout
    open(f"{OUT}/tui-{tag}.txt", "w").write(t)


tui("before")
live = set()


def resubscribe():
    """Agent panes come and go (a worker restarted gets a new pane): watch every one there is."""
    try:
        ids = [p["id"] for p in op.call("pane_list").get("panes", []) if p.get("kind") == "agent"]
    except Exception as e:
        log("pane_list", e)
        return
    for i in ids:
        if i not in live:
            try:
                op.rpc("pane/subscribe", {"pane": i})
                live.add(i)
                log("watching", i)
            except Exception as e:
                log("subscribe", i, e)


resubscribe()

# 4. sample
sizes = open(f"{OUT}/sizes.csv", "w")
sizes.write("t,pane,cols,rows\n")
reps = open(f"{OUT}/repaints.csv", "w")
reps.write("t,pane,clears\n")
seen = {}
changes = []
clears = 0
t0 = time.time()
while time.time() - t0 < SECS and op.p.poll() is None:
    t = round(time.time() - t0, 1)
    for n in op.drain():
        if n.get("method") != "pane/output":
            continue
        q = n.get("params", {})
        pane, kind = q.get("pane"), q.get("kind")
        size = None
        if kind == "resize":
            size = (q.get("cols"), q.get("rows"))
        elif kind == "snapshot":
            sn = q.get("snapshot") or {}
            size = (sn.get("cols"), sn.get("rows"))
        elif kind == "data":
            b = base64.b64decode(q.get("b64", ""))
            c = b.count(b"\x1b[2J")
            if c:
                clears += c
                reps.write(f"{t},{pane},{c}\n")
                log("ESC[2J", pane, c)
        elif kind in ("exit", "error", "lagged"):
            log("stream", pane, kind, q.get("message", ""))
            live.discard(pane)
        if size:
            if pane in seen and seen[pane] != size:
                changes.append((t, pane, seen[pane], size))
                log("SIZE CHANGE", pane, seen[pane], "->", size)
            seen[pane] = size
    for pane, (c, r) in seen.items():
        sizes.write(f"{t},{pane},{c},{r}\n")
    sizes.flush()
    reps.flush()
    if int(t) % 30 == 0:
        tui(f"t{int(t):03d}")
    if int(t) % 5 == 0:
        resubscribe()
    time.sleep(1)
tui("after")
main_changes, main_clears = len(changes), clears

# 5. positive control: a second TUI at another size that types (jonggrang2's repro) must move sizes
ctl = f"sjc-{name}"[:40]
subprocess.run(["tmux", "new-session", "-d", "-s", ctl, "-x", "120", "-y", "36", f"jonggrang attach --session {name}"])
time.sleep(4)
subprocess.run(["tmux", "send-keys", "-t", ctl, "x", "BSpace"])
t1 = time.time()
while time.time() - t1 < 15 and op.p.poll() is None:
    for n in op.drain():
        q = n.get("params", {})
        if n.get("method") == "pane/output" and q.get("kind") == "resize":
            size = (q.get("cols"), q.get("rows"))
            if seen.get(q.get("pane")) != size:
                changes.append(("control", q.get("pane"), seen.get(q.get("pane")), size))
                seen[q.get("pane")] = size
        if n.get("method") == "pane/output" and q.get("kind") == "data":
            clears += base64.b64decode(q.get("b64", "")).count(b"\x1b[2J")
    time.sleep(0.5)
subprocess.run(["tmux", "kill-session", "-t", ctl])
subprocess.run(["tmux", "kill-session", "-t", tmux])
op.p.kill()
summary = (f"session {name}\nmain window: {SECS} s with one TUI (160x45) attached and the app connected, {len(seen)} agent panes\n"
           f"  size changes: {main_changes}\n  ESC[2J in agent pane output: {main_clears}\n"
           f"control (second TUI 120x36 types one key): size changes {len(changes) - main_changes}, ESC[2J {clears - main_clears}\n"
           + "".join(f"  {c}\n" for c in changes) + f"final sizes: {seen}\n")
open(f"{OUT}/summary.txt", "w").write(summary)
print(summary)
