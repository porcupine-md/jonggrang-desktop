"""Real-host end-to-end flows for the desktop app (driven by run.sh; stdlib only, run with python3 -I).

The app runs under Xvfb against the real local jonggrang. Every action goes through the app
(xdotool clicks and keys). Every check reads state: a read-only operator connection scoped to the
throwaway project (team_status, task_list, agent_transcript, pane_read, diff), the app's own
storage log in the isolated XDG_DATA_HOME, and pixels of the window. Each flow also leaves a
screenshot.

Layout facts below are for the window's default size, 1280x800 at (0,0), in the dark theme.
"""

import json
import os
import re
import signal
import subprocess
import sys
import time

W, H = 1280, 800

# A command that keeps the worker busy. Claude Code refuses a standalone `sleep N`, and run.sh's
# project settings allow `python3 -c` so it runs without a prompt.
BUSY = "python3 -c 'import time; time.sleep({})'"


def log(msg):
    print(f"[e2e {time.strftime('%H:%M:%S')}] {msg}", flush=True)


class FlowFail(Exception):
    pass


# ---------------------------------------------------------------- operator (read-only MCP client)


class Operator:
    def __init__(self, project):
        self.project = project
        self.n = 0
        self.proc = subprocess.Popen(
            ["jonggrang", "mcp", "--operator", "--mode", "read-only", "--project", project],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self._rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                 "clientInfo": {"name": "jg-desktop-e2e", "version": "1"}})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _send(self, msg):
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()

    def _rpc(self, method, params):
        self.n += 1
        i = self.n
        self._send({"jsonrpc": "2.0", "id": i, "method": method, "params": params})
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise FlowFail(f"operator exited during {method}")
            msg = json.loads(line)
            if msg.get("id") == i:
                if "error" in msg:
                    raise FlowFail(f"operator {method}: {msg['error']}")
                return msg["result"]

    def call(self, tool, **args):
        if tool != "pane_read":
            args.setdefault("project", self.project)
        res = self._rpc("tools/call", {"name": tool, "arguments": args})
        text = "".join(c.get("text", "") for c in res.get("content", []))
        if res.get("isError"):
            raise FlowFail(f"{tool}: {text[:300]}")
        try:
            return json.loads(text)
        except ValueError:
            return text

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()


# ---------------------------------------------------------------- X helpers


class Screen:
    def __init__(self, display, out):
        self.env = dict(os.environ, DISPLAY=display)
        self.out = out
        self.n = 0
        self.overlays = 0

    def x(self, *args, check=True):
        r = subprocess.run(["xdotool", *map(str, args)], env=self.env, capture_output=True, text=True)
        if check and r.returncode != 0:
            raise FlowFail(f"xdotool {' '.join(map(str, args))}: {r.stderr.strip()}")
        return r.stdout

    def windows(self):
        out = self.x("search", "--onlyvisible", "--name", "", check=False)
        res = []
        for wid in out.split():
            geo = self.x("getwindowgeometry", wid, check=False)
            name = self.x("getwindowname", wid, check=False).strip()
            m = re.search(r"Geometry: (\d+)x(\d+)", geo)
            if m:
                res.append((wid, name, int(m.group(1)), int(m.group(2))))
        return res

    def app_window(self):
        for wid, name, w, h in self.windows():
            if name == "Jonggrang" and w > 100:
                return wid
        return None

    def hide_overlays(self):
        """The nsh dev server opens its own window over the app when a file in the shared
        checkout fails to build (another agent's WIP). Unmap it and count it for the report."""
        for wid, name, w, h in self.windows():
            if name == "nsh" and w > 100:
                self.x("windowunmap", wid, check=False)
                self.overlays += 1
                log(f"unmapped an nsh dev overlay window ({w}x{h})")

    def click(self, x, y, settle=0.6):
        self.hide_overlays()
        self.x("mousemove", x, y, "click", 1)
        time.sleep(settle)

    def key(self, *keys, settle=0.5):
        self.hide_overlays()
        for k in keys:
            self.x("key", k)
        time.sleep(settle)

    def type(self, text, settle=0.4):
        self.hide_overlays()
        self.x("type", "--delay", 4, text)
        time.sleep(settle)

    def rgb(self, x, y, w, h):
        """Raw RGB bytes of a screen region."""
        r = subprocess.run(["import", "-window", "root", "-crop", f"{w}x{h}+{x}+{y}", "-depth", "8", "rgb:-"],
                           env=self.env, capture_output=True)
        if r.returncode != 0 or len(r.stdout) < w * h * 3:
            raise FlowFail(f"screen capture failed: {r.stderr[:200]!r}")
        return r.stdout

    def pixels(self, x, y, w, h):
        b = self.rgb(x, y, w, h)
        return [(b[i], b[i + 1], b[i + 2]) for i in range(0, w * h * 3, 3)]

    def find(self, x0, y0, w, h, pred):
        """First pixel (x, y) in the region that satisfies pred, row by row."""
        px = self.pixels(x0, y0, w, h)
        for i, p in enumerate(px):
            if pred(p):
                return x0 + i % w, y0 + i // w
        return None

    def shot(self, name):
        self.hide_overlays()
        self.n += 1
        fn = f"{self.n:02d}-{name}.png"
        subprocess.run(["import", "-window", "root", "-crop", f"{W}x{H}+0+0", os.path.join(self.out, fn)],
                       env=self.env, check=False)
        return fn


def blue(p):  # primary button (Open app, Send, Approve)
    r, g, b = p
    return b > 200 and r < 170 and g > 140


def orange(p):  # "Allow once" on an approval card
    r, g, b = p
    return r > 200 and 130 < g < 200 and b < 130


def green_line(p):  # an added line's background in a diff
    r, g, b = p
    return g > r + 12 and g > b + 8 and g > 50


def differs(a, b, tol=30):
    """How many pixels differ noticeably between two equal-size captures."""
    n = 0
    for i in range(0, min(len(a), len(b)), 3):
        if abs(a[i] - b[i]) + abs(a[i + 1] - b[i + 1]) + abs(a[i + 2] - b[i + 2]) > tol:
            n += 1
    return n


class PromptOpen(FlowFail):
    """Raised inside a wait to end it at once."""


def wait_for(pred, timeout, what, interval=1.0):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            last = pred()
        except PromptOpen:
            raise
        except FlowFail:
            last = None
        if last:
            return last
        time.sleep(interval)
    raise FlowFail(f"timed out after {timeout:.0f}s waiting for {what}")


# ---------------------------------------------------------------- the run


class Run:
    def __init__(self, a):
        self.a = a
        self.name = a["name"]
        self.session = a["session"]
        self.project = a["project"]
        self.out = a["out"]
        self.scr = Screen(a["display"], self.out)
        self.op = Operator(self.project)
        self.storage = os.path.join(a["data"], "dev.jonggrang.app", "storage.log")
        self.results = []
        self.notes = []
        self.task_id = None
        self.transcripts = {}
        self.worker_open = False

    # ---- state helpers

    def status(self):
        return self.op.call("team_status")

    @staticmethod
    def st(ag):
        """An agent's state: `state` when the host reports one, else `status` (a needs-trust agent
        has state null and status needs-trust; a 0.53 host reports state idle with status
        needs-trust, so needs-trust wins)."""
        if ag.get("status") == "needs-trust":
            return "needs-trust"
        return ag.get("state") or ag.get("status")

    def agent(self, name):
        for ag in self.status().get("agents", []):
            if ag.get("name") == name:
                return ag
        raise FlowFail(f"agent {name} is not on the team")

    def transcript(self, agent):
        """Every transcript event so far: agent_transcript pages from the start, so follow the
        cursor and keep what was read."""
        seen, cursor = self.transcripts.setdefault(agent, ([], [None]))
        for _ in range(50):
            args = {"agent": agent}
            if cursor[0]:
                args["after"] = cursor[0]
            r = self.op.call("agent_transcript", **args)
            ev = r.get("events", []) if isinstance(r, dict) else []
            seen.extend((e.get("kind"), e.get("text") or "") for e in ev)
            if r.get("cursor"):
                cursor[0] = r["cursor"]
            if not ev:
                break
        return seen

    def said(self, agent, needle, kinds=("user",)):
        return any(needle in t for k, t in self.transcript(agent) if k in kinds)

    def pane(self, agent):
        p = self.agent(agent).get("pane")
        if not p:
            raise FlowFail(f"{agent} has no pane")
        return self.op.call("pane_read", pane=f"{self.session}/{p}", lines=40)

    def last_opened(self):
        """nsh keeps Storage as storage.json (all entries) plus storage.log (changes since, one JSON
        line each); on quit the log is folded into the json file. Read both, the log last."""
        key = "jonggrang.lastOpened"
        value = None
        try:
            with open(os.path.join(os.path.dirname(self.storage), "storage.json"), encoding="utf-8") as f:
                value = json.load(f).get(key)
        except (OSError, ValueError, AttributeError):
            pass
        try:
            with open(self.storage, encoding="utf-8") as f:
                for line in f:
                    if f'"{key}"' not in line:
                        continue
                    try:
                        ch = json.loads(line)
                    except ValueError:
                        continue
                    value = ch[2] if len(ch) > 2 else None
        except OSError:
            pass
        if not value:
            return None
        try:
            return json.loads(value).get("project")
        except (ValueError, AttributeError):
            return None

    def solid_button(self, x0, y0, w, h, pred, min_w=60, max_w=260):
        """Centre (x, y) of the lowest solid block of `pred` pixels in the region: rows with
        min_w..max_w matching pixels (a button, not text, a border or a selected card's outline)."""
        px = self.scr.pixels(x0, y0, w, h)
        rows = {}
        for i, p in enumerate(px):
            if pred(p):
                rows.setdefault(i // w, []).append(i % w)
        solid = [y for y, xs in rows.items() if min_w <= len(xs) <= max_w]
        if not solid:
            return None
        bottom = max(solid)
        block = [y for y in solid if bottom - y < 30]
        xs = rows[bottom]
        return x0 + (min(xs) + max(xs)) // 2, y0 + (min(block) + bottom) // 2

    def first_run_button(self):
        """Open app on First run: the blue button at the bottom right of the card."""
        return self.solid_button(640, 380, 360, 420, blue)

    def idle(self, agent, timeout=240):
        def ok():
            ag = self.agent(agent)
            if ag.get("needs_input"):
                # A prompt left by an earlier flow never clears by itself.
                raise PromptOpen(f"{agent} still waits on a prompt: {str(ag['needs_input'])[:120]}")
            return self.st(ag) in ("idle", "waiting")
        wait_for(ok, timeout, f"{agent} to be idle", interval=2)

    def open_agent(self, name):
        self.scr.key("ctrl+k", settle=0.8)
        self.scr.type(name, settle=1.0)
        # The palette lists commands first ("Message worker-1", "Stop worker-1"), then the agent row.
        # Go to the agents section with the '@' prefix instead: it lists only agents.
        self.scr.key("ctrl+a", "BackSpace")
        self.scr.type("@" + name, settle=1.0)
        self.scr.key("Return", settle=1.5)
        self.worker_open = name == "worker-1"

    def busy_on(self, command, timeout=90):
        """Wait until worker-1 works and its pane shows `command` running (not refused)."""
        def running():
            if self.st(self.agent("worker-1")) != "working":
                return False
            return "time.sleep(" in json.dumps(self.pane("worker-1"))
        wait_for(running, timeout, f"worker-1 to run {command}", interval=1.5)
        time.sleep(3)
        if self.st(self.agent("worker-1")) != "working":
            raise FlowFail(f"worker-1 stopped at once instead of running {command}")

    def send_in_composer(self, text):
        """The agent view's composer sits at the bottom of the window. Flow 4 opens worker-1; a
        run with --only that skips it opens worker-1 here first."""
        if not self.worker_open:
            self.open_agent("worker-1")
        self.scr.click(600, 723)
        self.scr.type(text)
        self.scr.key("Return", settle=1.0)

    # ---- flows

    def flow(self, num, title, fn):
        log(f"flow {num}: {title}")
        t0 = time.time()
        shot, detail, ok = None, "", False
        try:
            detail, shot = fn()
            ok = True
        except FlowFail as e:
            detail = str(e)
        except Exception as e:  # a bug in the script still counts as a failed flow
            detail = f"{type(e).__name__}: {e}"
        if shot is None:
            try:
                shot = self.scr.shot(f"f{num}-fail" if not ok else f"f{num}")
            except Exception:
                shot = None
        dt = time.time() - t0
        self.results.append((num, title, ok, dt, detail, shot))
        log(f"flow {num}: {'PASS' if ok else 'FAIL'} in {dt:.1f}s · {detail}")

    def pick_first_run_project(self):
        """First run preselects the most recently used running project, and busy real projects on
        the host outrank the fresh throwaway one. So: "Show all", filter by the throwaway name and
        click the one row left (window at its default size)."""
        self.scr.click(440, 599, settle=1.5)   # Show all
        self.scr.click(600, 438, settle=0.5)   # the filter field
        self.scr.type(self.name)
        time.sleep(1.5)
        self.scr.click(560, 472, settle=1.5)   # the first (only) row
        self.scr.shot("first-run-picked")

    def f1_connect(self):
        wait_for(self.scr.app_window, 600, "the app window", interval=2)
        wait_for(self.first_run_button, 90, "First run's Open app button", interval=1.5)
        time.sleep(3)
        self.pick_first_run_project()
        btn = wait_for(self.first_run_button, 30, "First run's Open app button", interval=1.0)
        s1 = self.scr.shot("first-run")
        login = self.claude_login()
        self.scr.click(btn[0], btn[1], settle=2)
        wait_for(lambda: self.last_opened() == self.name, 30, f"lastOpened = {self.name}")
        # The throwaway team starts with Claude's "Trust this folder?" dialog (up --ask). Answer it
        # with the board banner's "Trust all".
        def trusting():
            return [a["name"] for a in self.status()["agents"] if self.st(a) == "needs-trust"]
        waiting = []
        try:
            waiting = wait_for(trusting, 90, "a trust prompt", interval=2)
        except FlowFail:
            pass
        if waiting:
            s2 = self.scr.shot("board-trust-banner")
            self.scr.click(1219, 80, settle=3)
            wait_for(lambda: not trusting(), 60, "every trust prompt to be answered", interval=2)
        s3 = self.scr.shot("board")
        return (f"opened {self.name} from First run (lastOpened saved; {login}, see {s1}); trusted "
                f"{', '.join(waiting) or 'nothing'} from the banner", s3)

    def claude_login(self):
        """The host's harness_status for claude, as First run's login row should show it (0.54
        logged_in_source: "claude signed in · credential file" / "· env key"). Only names the
        source; the row itself is checked on the first-run shot."""
        try:
            r = self.op.call("harness_status")
        except FlowFail as e:
            return f"harness_status failed: {e}"
        rows = r if isinstance(r, list) else (r.get("harnesses") or r.get("items") or []) if isinstance(r, dict) else []
        c = next((h for h in rows if isinstance(h, dict) and h.get("harness") == "claude"), None)
        if c is None:
            return "host harness_status has no claude row"
        words = {"credential_file": "credential file", "env": "env key"}.get(c.get("logged_in_source"))
        src = f" · {words}" if words else ("" if "logged_in_source" in c else " (0.53 host: no source)")
        return f"host login row: claude logged_in={c.get('logged_in')}{src}"

    def f2_goal(self):
        self.scr.key("ctrl+shift+b", settle=1.5)
        self.idle("lead", timeout=180)
        # With no tasks yet the board is the "What should the team build?" card; its text box is
        # in the middle of the window once the trust banner is gone.
        self.scr.click(770, 340)
        goal = ("Plan exactly one task, id hello, for worker-1: create hello.txt containing the word hi. "
                "paths: hello.txt. accept: test -f hello.txt. Add no other tasks, and never approve or "
                "review tasks yourself: the user approves in the app.")
        self.scr.type(goal)
        s = self.scr.shot("goal-typed")
        # Return in this multiline box inserts a newline and there is no key to send: click the
        # blue "Send to lead" button under the text (the only blue in the card's right part).
        btn = self.scr.find(990, 300, 1, 300, blue)
        if not btn:
            raise FlowFail("no Send to lead button under the goal box")
        self.scr.click(btn[0], btn[1] + 6, settle=1.0)
        wait_for(lambda: self.said("lead", "Plan exactly one task"), 30, "the goal in the lead's transcript")
        return "the goal reached the lead's transcript", s

    def f3_tasks(self):
        def task():
            # task_list answers a plain sentence (not JSON) while there are no tasks; team_status's
            # `tasks` is always a list.
            ts = self.status().get("tasks")
            return ts[0] if isinstance(ts, list) and ts else None
        t = wait_for(task, 300, "the lead to add a task", interval=3)
        self.task_id = t.get("id")
        time.sleep(2)
        self.scr.key("ctrl+shift+b", settle=1.5)
        self.scr.click(462, 23, settle=1.5)  # Kanban
        s1 = self.scr.shot("kanban")
        kanban = self.scr.rgb(280, 150, 990, 200)
        self.scr.click(522, 23, settle=1.5)  # List
        s2 = self.scr.shot("list")
        listed = self.scr.rgb(280, 150, 990, 200)
        self.scr.click(462, 23, settle=1.0)
        if differs(kanban, listed) < 500:
            raise FlowFail("the List view looks like the Kanban view (the toggle did not switch)")
        return f"task {self.task_id} ({t.get('status')}) on the board; Kanban {s1}, List {s2}", s2

    def f4_live(self):
        self.open_agent("worker-1")
        area = (290, 60, 640, 400)
        before = self.scr.rgb(*area)
        n0 = len(self.transcript("worker-1"))
        s0 = self.scr.shot("worker-conversation")
        changed = 0
        end = time.time() + 240
        while time.time() < end:
            time.sleep(3)
            n = len(self.transcript("worker-1"))
            now = self.scr.rgb(*area)
            if n > n0 and differs(before, now) > 300:
                changed = n - n0
                break
            st = self.st(self.agent("worker-1"))
            if n == n0 and st in ("idle", "waiting"):
                # Nothing left to do for the task: make the worker say something.
                self.send_in_composer("Reply with one short sentence: what did you just do?")
                n0 = len(self.transcript("worker-1"))
        if not changed:
            raise FlowFail("the worker's transcript or the Conversation did not change while it worked")
        s1 = self.scr.shot("worker-conversation-live")
        return f"{changed} new transcript events appeared and the Conversation redrew ({s0} → {s1})", s1

    def f5_permission(self):
        self.idle("worker-1")
        # A command Claude asks about: read-only ones (date, ls …) and mkdir in the project run
        # without a prompt; rm always asks (the throwaway project's settings allow only a few).
        self.send_in_composer("Use the Bash tool to run exactly this command and nothing else: rm -rf e2e-perm-check")
        def prompted():
            n = self.agent("worker-1").get("needs_input")
            return n if n else None
        ni = wait_for(prompted, 120, "a permission prompt on worker-1", interval=2)
        time.sleep(2)
        s1 = self.scr.shot("approval-card")
        btn = self.allow_once_button()
        if not btn:
            raise FlowFail("no Allow once button on the approval card")
        answered = lambda: not self.agent("worker-1").get("needs_input")
        clicks = 0
        for _ in range(3):
            self.scr.click(*btn, settle=2)
            clicks += 1
            try:
                wait_for(answered, 10, "the prompt to be answered")
                break
            except FlowFail:
                btn = self.allow_once_button() or btn
        else:
            # Unblock the worker so the later flows can run: the card's own key, 1.
            self.scr.key("1", settle=3)
            how = "the 1 key answered it" if answered() else "the 1 key did not answer it either"
            self.notes.append(f"Flow 5: three clicks on Allow once at {btn} did not answer the prompt; {how}.")
            raise FlowFail(f"three clicks on Allow once did not answer the prompt ({how})")
        if clicks > 1:
            self.notes.append(f"Flow 5: the first click on Allow once did nothing; click {clicks} answered it.")
        s2 = self.scr.shot("approval-answered")
        kind = ni.get("kind", "?") if isinstance(ni, dict) else ni
        return f"prompt ({kind}) answered with Allow once from the card, click {clicks} ({s1})", s2

    def allow_once_button(self):
        """Centre of the approval card's orange "Allow once" button (above the composer, right
        side); the card's border is orange too, hence the solid-block scan."""
        return self.solid_button(640, 380, 300, 320, orange, min_w=40, max_w=199)

    def f6_reply(self):
        self.idle("worker-1")
        t0 = time.time()
        self.send_in_composer("Reply with just the word PONG.")
        wait_for(lambda: self.said("worker-1", "Reply with just the word PONG"), 15,
                 "the message in the transcript (sent at once)", interval=0.5)
        sent = time.time() - t0
        wait_for(lambda: self.said("worker-1", "PONG", kinds=("assistant",)), 120, "the reply PONG")
        s = self.scr.shot("reply")
        return f"delivered {sent:.1f}s after Return (not queued); the worker answered PONG", s

    def f7_queue(self):
        self.idle("worker-1")
        self.send_in_composer(f"Use the Bash tool to run exactly this command in the foreground: {BUSY.format(25)}")
        self.busy_on(BUSY.format(25))
        self.send_in_composer("After that, reply with just the word QUEUED-OK.")
        time.sleep(1.5)
        s1 = self.scr.shot("queued")
        if self.st(self.agent("worker-1")) != "working":
            raise FlowFail("worker-1 was no longer busy when the message was sent: queueing not tested")
        if self.said("worker-1", "QUEUED-OK"):
            raise FlowFail("the message went in while the worker was busy instead of being queued")
        wait_for(lambda: self.said("worker-1", "QUEUED-OK"), 180, "the queued message to be delivered", interval=2)
        wait_for(lambda: self.said("worker-1", "QUEUED-OK", kinds=("assistant",)), 120, "the reply QUEUED-OK")
        s2 = self.scr.shot("queued-delivered")
        return f"queued while busy ({s1}), delivered when the worker was free and answered", s2

    def f8_stop(self):
        self.idle("worker-1")
        self.send_in_composer(f"Use the Bash tool to run exactly this command in the foreground: {BUSY.format(120)}")
        self.busy_on(BUSY.format(120))
        time.sleep(2)
        before = self.stop_button()
        s0 = self.scr.shot("stop-before")
        if before != "stop":
            raise FlowFail(f"the composer's Stop button is not shown while worker-1 works (probe: {before}; {s0})")
        self.scr.key("ctrl+k", settle=0.8)
        # "Stop <agent>" is listed only while the agent works (search only, so type it).
        self.scr.type("Stop worker-1", settle=1.0)
        s1 = self.scr.shot("palette-stop")
        t0 = time.time()
        self.scr.key("Return", settle=0.2)
        # App side: within ~3 s the composer's Stop reads "Stopping…" (its esc chip goes) or is gone.
        try:
            ack = wait_for(lambda: (p := self.stop_button()) != "stop" and p, 3, "Stop to read Stopping… or go",
                           interval=0.2)
        except FlowFail:
            raise FlowFail(f"the composer still shows Stop (not Stopping…) 3 s after Return ({self.scr.shot('stop-not-acked')})")
        t_ack = time.time() - t0
        s_ack = self.scr.shot("stopping")
        # Claude writes "[Request interrupted by user …]" to the transcript (and "Interrupted" in
        # the pane). The host's state can stay `working` for a while after that: report it.
        def interrupted():
            return (any("nterrupted" in t for _, t in self.transcript("worker-1"))
                    or "nterrupt" in json.dumps(self.pane("worker-1")))
        wait_for(interrupted, 30, "worker-1 to be interrupted (the command runs 120s)", interval=1)
        dt = time.time() - t0
        # The Stop button goes within ~5 s of the interrupt, even while the host still says working.
        t_int = time.time()
        try:
            wait_for(lambda: self.stop_button() == "gone", 5, "the Stop button to go", interval=0.3)
        except FlowFail:
            raise FlowFail(f"worker-1 was interrupted {dt:.1f}s after Return, but the composer still shows "
                           f"{self.stop_button()} 5 s later (host: {self.st(self.agent('worker-1'))}; "
                           f"{self.scr.shot('stop-stuck')})")
        t_gone = time.time() - t_int
        try:
            wait_for(lambda: self.st(self.agent("worker-1")) in ("idle", "waiting"), 20, "idle", interval=1)
            state = f"idle {time.time() - t0:.1f}s after Return"
        except FlowFail:
            state = f"but the host still reports `{self.st(self.agent('worker-1'))}` {time.time() - t0:.0f}s later"
            self.notes.append("After Stop interrupted worker-1, the host kept reporting it `working` "
                              "(the app shows Working and a Stop button).")
        s2 = self.scr.shot("stopped")
        return (f"Stop worker-1 from the palette: composer showed {ack} {t_ack:.1f}s after Return ({s_ack}); "
                f"interrupted {dt:.1f}s after Return; Stop button gone {t_gone:.1f}s after the interrupt; {state} "
                f"({s0}, {s1})"), s2

    def stop_button(self):
        """Probe the composer's Stop button (agent view, right of the token meter, left of Send):
        "stop" when its square icon and esc chip show, "stopping" when only the icon shows (the
        chip is hidden while it reads Stopping…), "gone" when there is no icon."""
        x0, y0, w, h = 730, 745, 170, 28
        px = self.scr.pixels(x0, y0, w, h)
        lit = [[sum(px[y * w + x]) > 240 for x in range(w)] for y in range(h)]

        def hrun(y, x, n):
            return all(lit[y][x + i] for i in range(n))
        icon = False
        for y in range(h - 9):
            for x in range(w - 12):
                if not (lit[y][x] and hrun(y, x, 8)):
                    continue
                for d in (8, 9, 10, 11):
                    if y + d < h and hrun(y + d, x, 8) and all(lit[y + k][x] for k in range(d + 1)):
                        icon = True
                        break
                if icon:
                    break
            if icon:
                break
        # The esc chip: a raised block (~#252629) at least 10 px wide on 10+ rows.
        chip_rows = 0
        for y in range(h):
            n = sum(1 for x in range(w) if all(abs(c - t) <= 5 for c, t in zip(px[y * w + x], (37, 38, 41))))
            chip_rows += n >= 10
        if not icon:
            return "gone"
        return "stop" if chip_rows >= 10 else "stopping"

    def f9_drawer(self):
        tid = self.task_id or "hello"
        wait_for(lambda: self.op.call("task_get", id=tid).get("status") == "approval", 300,
                 f"task {tid} to wait in approval", interval=3)
        diff = self.op.call("diff", task=tid)
        dtext = diff.get("diff", "") if isinstance(diff, dict) else str(diff)
        if "+" not in dtext:
            raise FlowFail(f"the host has no diff for {tid}")
        self.scr.key("Escape")
        self.scr.key("ctrl+k", settle=0.8)
        self.scr.type("#" + tid, settle=1.0)
        self.scr.key("Return", settle=2.0)
        self.scr.click(711, 146, settle=2.0)  # Changes tab
        s = self.scr.shot("drawer-changes")
        if not self.scr.find(500, 170, 760, 300, green_line):
            raise FlowFail("the drawer's Changes tab shows no added line")
        return f"drawer of {tid} open; Changes shows the diff's added line", s

    def f10_approve(self):
        tid = self.task_id or "hello"
        btn = self.scr.find(1110, 760, 150, 26, blue)
        if not btn:
            raise FlowFail("no Approve button in the drawer footer")
        self.scr.click(btn[0] + 30, btn[1] + 6, settle=2)
        wait_for(lambda: self.op.call("task_get", id=tid).get("status") == "done", 60, f"{tid} to be done")
        s = self.scr.shot("approved")
        self.scr.key("Escape")
        return f"{tid} approved from the drawer: done on the host", s

    def other_project(self):
        r = subprocess.run(["jonggrang", "projects", "list", "--json"], capture_output=True, text=True)
        try:
            data = json.loads(r.stdout)
        except ValueError:
            return None
        items = data.get("projects", []) if isinstance(data, dict) else data
        names = [p.get("name") for p in items]
        # The palette's fuzzy match also searches the path hint, so a short name like "KOKO" can
        # pick another project. Prefer this checkout's own project (running while a jonggrang team
        # works here), then any other running one with a unique name.
        repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
        for p in items:
            n = p.get("name")
            if p.get("path") and os.path.realpath(p["path"]) == repo and p.get("running") and names.count(n) == 1:
                return n
        for p in items:
            n = p.get("name")
            if (n != self.name and p.get("running") and names.count(n) == 1
                    and not n.startswith(("jge2e-", "jgrob-"))):
                return n
        return None

    def switch(self, name):
        """Palette "Switch to <name>" scopes the app to that project by itself (stable-fix-2): no
        extra click. The caller waits for lastOpened to change before anything else, so a
        regression where it only opens the project page fails the flow."""
        self.scr.key("Escape")
        self.scr.key("ctrl+k", settle=0.8)
        self.scr.type(f"Switch to {name}", settle=1.2)
        self.scr.key("Return", settle=0.5)

    def f11_switch(self):
        other = self.other_project()
        if not other:
            raise FlowFail("no other running project on this host to switch to")
        self.switch(other)
        wait_for(lambda: self.last_opened() == other, 20, f"lastOpened = {other}")
        time.sleep(2)
        s1 = self.scr.shot("other-project")
        self.switch(self.name)
        wait_for(lambda: self.last_opened() == self.name, 20, f"lastOpened = {self.name}")
        time.sleep(2)
        s2 = self.scr.shot("switched-back")
        return f"switched to {other} ({s1}) and back (lastOpened follows)", s2

    def expected_needs_you(self):
        st = self.status()
        return sum(1 for a in st.get("agents", []) if a.get("needs_input")) + len(st.get("approvals", []))

    def inbox_cards(self):
        """Cards in the Inbox list: runs of the card fill down x=292 (the left border column)."""
        col = self.scr.pixels(292, 100, 1, 660)
        bg = col[-1]
        runs, inside = 0, False
        for p in col:
            card = sum(abs(p[i] - bg[i]) for i in range(3)) > 12
            if card and not inside:
                runs += 1
            inside = card
        return runs

    def f12_inbox(self):
        self.scr.key("ctrl+shift+i", settle=2)
        self.scr.click(922, 23, settle=1.5)  # the "Needs you" filter
        exp = self.expected_needs_you()
        got = self.inbox_cards()
        s = self.scr.shot("inbox")
        self.scr.click(853, 23, settle=0.5)  # back to All
        badge = self.scr.find(228, 182, 20, 20, orange)
        if got != exp:
            raise FlowFail(f"Inbox shows {got} needs-you card(s), the host has {exp} (prompts + approvals)")
        if bool(badge) != (exp > 0):
            raise FlowFail(f"sidebar Inbox badge {'shown' if badge else 'missing'} with {exp} item(s)")
        return f"{got} needs-you card(s) = {exp} on the host; sidebar badge {'shown' if badge else 'hidden'}", s

    def f13_palette(self):
        self.scr.key("ctrl+shift+b", settle=1)
        area = (320, 120, 640, 400)
        closed = self.scr.rgb(*area)
        t0 = time.time()
        self.scr.key("ctrl+k", settle=0)
        opened = wait_for(lambda: (lambda c: c if differs(closed, c) > 2000 else None)(self.scr.rgb(*area)),
                          3, "the palette to open", interval=0.02)
        t_open = time.time() - t0
        s1 = self.scr.shot("palette")
        t1 = time.time()
        self.scr.x("type", "--delay", 0, "worker")
        wait_for(lambda: differs(opened, self.scr.rgb(*area)) > 300, 3, "the list to filter", interval=0.02)
        t_filter = time.time() - t1
        s2 = self.scr.shot("palette-filtered")
        self.scr.key("Escape")
        if t_open > 1.0 or t_filter > 1.0:
            raise FlowFail(f"slow: open {t_open * 1000:.0f} ms, filter {t_filter * 1000:.0f} ms")
        return f"opened in {t_open * 1000:.0f} ms, filtered in {t_filter * 1000:.0f} ms (screen polling, ~60 ms resolution)", s2

    def f14_relaunch(self):
        r = subprocess.run([self.a["relaunch"]], capture_output=True, text=True)
        if r.returncode != 0:
            raise FlowFail(f"relaunch failed: {r.stderr.strip()[:300]}")
        t0 = time.time()
        wait_for(self.scr.app_window, 300, "the relaunched window", interval=1)
        time.sleep(6)
        if self.first_run_button():
            raise FlowFail("the relaunch showed First run instead of the project")
        if self.last_opened() != self.name:
            raise FlowFail(f"lastOpened is {self.last_opened()} after the relaunch")
        s = self.scr.shot("relaunched")
        return f"window back {time.time() - t0:.1f}s after launch, straight into {self.name} (no First run)", s

    # ---- flow 15: a shell of the app's own (SDK 0.53+: pane_open_shell / pane_write / pane_resize;
    # 0.54: pane_open_shell {name})

    def shells(self):
        r = self.op.call("pane_list")
        return {p.get("qualified_id") or p.get("id"): p for p in r.get("panes", []) if p.get("kind") == "shell"}

    def shell_text(self, pane):
        t = self.op.call("pane_read", pane=pane, lines=60)
        return t if isinstance(t, str) else json.dumps(t)

    def sidebar_runs(self, top, height, lo, hi):
        """Runs of non-background pixels down x=20 of the sidebar, lo..hi px tall: (start, end) y."""
        col = self.scr.pixels(20, top, 1, height)
        counts = {}
        for p in col:
            counts[p] = counts.get(p, 0) + 1
        bg = max(counts, key=counts.get)
        runs, start = [], None
        for i, p in enumerate(col + [bg]):
            off = sum(abs(p[k] - bg[k]) for k in range(3)) > 10
            if off and start is None:
                start = i
            elif not off and start is not None:
                runs.append((top + start, top + i))
                start = None
        return [(a, b) for a, b in runs if lo <= b - a <= hi]

    def shells_header(self):
        """The y of the sidebar's "Shells (n)" header: under the Agents section, whose rows are 52
        px apart from y 260 (the agents shown: count their 16 px avatars down x=20)."""
        n = len(self.sidebar_runs(240, 500, 12, 20))
        return 258 + 52 * n

    def shell_row(self, header):
        """The selected shell row under the Shells header (bg-raised, h-7): the lowest 22-32 px
        run of non-background pixels down x=20. Returns its centre y or None."""
        rows = self.sidebar_runs(header + 14, 760 - header - 14, 22, 32)
        return (rows[-1][0] + rows[-1][1]) // 2 if rows else None

    def stty(self, pane, tag):
        """Types `stty size` into the focused shell; returns (rows, cols) from the pane's output."""
        self.scr.type(f"echo {tag} $(stty size)", settle=0.2)
        self.scr.key("Return", settle=0.5)
        def got():
            m = re.findall(rf"^{tag} (\d+) (\d+)\s*$", self.shell_text(pane), re.M)
            return (int(m[-1][0]), int(m[-1][1])) if m else None
        return wait_for(got, 15, f"`{tag}` stty size output in the shell", interval=0.5)

    def f15_shell(self):
        before = set(self.shells())
        self.scr.key("Escape")
        self.scr.key("ctrl+k", settle=0.8)
        self.scr.type("New shell", settle=1.2)
        self.scr.key("Return", settle=2.0)
        new = wait_for(lambda: [p for p in self.shells() if p not in before], 20, "a new shell pane on the host")
        pane = new[0]
        # 0.54 pane names: the app's New shell passes "shell N", and pane_list shows it as `name`
        # (a 0.54 host always has the key, null without a name; a 0.53 host has no key).
        info = self.shells().get(pane, {})
        pname = info.get("name")
        if "name" in info and not re.fullmatch(r"shell \d+", pname or ""):
            raise FlowFail(f"the new shell {pane} is named {pname!r} in pane_list, not \"shell N\"")
        named = f"named {pname!r} in pane_list" if "name" in info else "unnamed (0.53 host: no pane names)"
        time.sleep(2)
        # Type into the framed terminal (a click gives it the keyboard): raw pane_write on 0.53, no
        # candi confirm for a shell the app opened.
        self.scr.click(600, 350, settle=0.8)
        self.scr.type("echo hi", settle=1.0)
        typed = self.shell_text(pane)
        self.scr.key("Return", settle=0.5)
        try:
            wait_for(lambda: re.search(r"^hi\s*$", self.shell_text(pane), re.M), 15,
                     "`hi` on its own line in the shell (typing reached it with no confirm)", interval=0.5)
        except FlowFail as e:
            raise FlowFail(f"{e}; host pane before Return: {typed[-200:]!r}; after: {self.shell_text(pane)[-200:]!r}")
        s1 = self.scr.shot("shell-echo-hi")
        size1 = self.stty(pane, "S1")
        # Resize the window: the app resizes its own shell to the view's grid (pane_resize).
        wid = self.scr.app_window()
        # 1100x680 keeps the desktop layout (under ~1024 px the tablet layout remounts the view,
        # which leaves focus mode); click the terminal again after each resize all the same.
        self.scr.x("windowsize", wid, 1100, 680)
        time.sleep(3)
        self.scr.click(600, 350, settle=0.8)
        size2 = self.stty(pane, "S2")
        s2 = self.scr.shot("shell-resized")
        self.scr.x("windowsize", wid, W, H)
        time.sleep(3)
        self.scr.click(600, 350, settle=0.8)
        size3 = self.stty(pane, "S3")
        if not (size2[0] < size1[0] and size2[1] < size1[1]):
            raise FlowFail(f"the shell kept its size after the window shrank: {size1} -> {size2} (rows, cols)")
        if size3 != size1:
            raise FlowFail(f"the shell did not follow the window back: {size1} -> {size3} (rows, cols)")
        # A second shell: each shows once in the sidebar ("shell 1", "shell 2"; shell-names-dup: on
        # 0.54 the row's second line repeated the name). pane_list names them apart; the shot is
        # checked by eye.
        # The sidebar's New shell (the + on the Shells header): a click there also takes the
        # keyboard from the terminal, which Esc Esc right after typing does not reliably.
        header = self.shells_header()
        self.scr.click(244, header, settle=2.0)
        new2 = wait_for(lambda: [p for p in self.shells() if p not in before and p != pane], 20, "a second new shell pane on the host")
        pane2 = new2[0]
        names = [self.shells().get(x, {}).get("name") for x in (pane, pane2)]
        if "name" in info and (len(set(names)) != 2 or not all(re.fullmatch(r"shell \d+", n or "") for n in names)):
            raise FlowFail(f"the two shells are named {names} in pane_list, not two different \"shell N\"")
        time.sleep(2)
        self.scr.key("Escape", "Escape", settle=0.8)
        header = self.shells_header()
        self.scr.click(60, header, settle=1.0)  # "Shells (2)": the section starts collapsed
        s4 = self.scr.shot("shell-two-rows")
        # Close the open (second) one: the sidebar row's context menu, Close Shell…, then the
        # dialog's Close shell.
        pane = pane2
        y = self.shell_row(header)
        if y is None:
            raise FlowFail(f"no selected shell row under the sidebar's Shells header (y {header}) to close it from")
        self.scr.x("mousemove", 100, y, "click", 3)
        time.sleep(0.8)
        red = lambda p: p[0] > 170 and p[1] < 120 and p[2] < 120
        item = self.scr.find(100, max(0, y - 200), 300, 400, red)
        if not item:
            raise FlowFail("the shell row's context menu shows no Close Shell… entry")
        self.scr.click(item[0] + 10, item[1] + 3, settle=1.0)
        btn = wait_for(lambda: self.solid_button(340, 200, 600, 400, red), 5, "the Close shell button")
        s3 = self.scr.shot("shell-close-dialog")
        self.scr.click(btn[0], btn[1], settle=1.5)
        wait_for(lambda: pane not in self.shells(), 15, f"{pane} gone on the host")
        return (f"{new[0]} {named}: `echo hi` printed hi ({s1}); stty size {size1} -> {size2} at 1100x680 ({s2}) -> {size3} "
                f"back at {W}x{H}; a second shell {pane2} (pane_list names {names}; sidebar {s4}); "
                f"{pane2} closed from the sidebar ({s3})"), None

    # ---- report

    def report(self, meta):
        ok = sum(1 for r in self.results if r[2])
        lines = [f"# Real-host e2e run {meta['stamp']}", "",
                 f"**{ok}/{len(self.results)} flows passed.**", "",
                 "| Item | Value |", "|---|---|"]
        for k, v in meta["table"]:
            lines.append(f"| {k} | {v} |")
        lines += ["", "## Flows", "", "| # | Flow | Result | Time | Check | Shot |", "|---|---|---|---|---|---|"]
        for num, title, good, dt, detail, shot in self.results:
            d = detail.replace("|", "\\|").replace("\n", " ")
            lines.append(f"| {num} | {title} | {'PASS' if good else '**FAIL**'} | {dt:.1f}s | {d} | "
                         f"{f'[{shot}]({shot})' if shot else ''} |")
        lines += ["", "## Notes", ""]
        if self.scr.overlays:
            self.notes.append(f"The nsh dev server opened its error overlay {self.scr.overlays} time(s) "
                              "(a file in the shared checkout failed to build); the script unmapped it.")
        lines += [f"- {n}" for n in self.notes] or ["- none"]
        with open(os.path.join(self.out, "report.md"), "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        return ok == len(self.results)


FLOWS = [
    (1, "connect + open project", "f1_connect"),
    (2, "send the goal to the lead from the Board", "f2_goal"),
    (3, "tasks appear in Kanban and List", "f3_tasks"),
    (4, "open a worker, the Conversation updates live", "f4_live"),
    (5, "approve a permission prompt from the card", "f5_permission"),
    (6, "reply to a plain question (sent at once)", "f6_reply"),
    (7, "queue a message while busy, delivered", "f7_queue"),
    (8, "Stop interrupts", "f8_stop"),
    (9, "open the task drawer, the diff shows", "f9_drawer"),
    (10, "approve a review", "f10_approve"),
    (11, "switch project and back", "f11_switch"),
    (12, "Inbox counts match the board", "f12_inbox"),
    (13, "palette opens and filters instantly", "f13_palette"),
    # 15 runs before 14: it needs the app open, and 14 quits it.
    (15, "open a shell (named on 0.54), type echo hi, resize, close", "f15_shell"),
    (14, "quit and relaunch, state is kept (opens straight in)", "f14_relaunch"),
]


def main():
    # run.sh's trap sends TERM on Ctrl+C: still write the report of the flows so far.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    a = json.loads(sys.argv[1])
    run = Run(a)
    only = set(a.get("only") or [])
    try:
        for num, title, meth in FLOWS:
            if only and num not in only:
                continue
            run.flow(num, title, getattr(run, meth))
            if num == 1 and not run.results[-1][2]:
                run.notes.append("Flow 1 failed, so the other flows were skipped.")
                break
    finally:
        run.op.close()
        ok = run.report(a["meta"])
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
