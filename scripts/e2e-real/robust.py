"""Real-host robustness run of the desktop app: `run.sh --robust` (see README.txt here).

Reuses e2e.py's Run for First run, then checks recovery and runs a soak:
  - the app's operator child is killed (SIGKILL) and ended (SIGTERM, as a jonggrang upgrade does):
    the app must be online again within ROBUST_RECOVERY_S (5 s) with no error toast
  - the team is stopped and started while the project is open (no toast)
  - sleep/wake: the app process is SIGSTOPped for ROBUST_SLEEP_S (60 s), then SIGCONTed; a
    connection that drops must be back within ROBUST_RECOVERY_S, with no toast
  - the soak (--minutes N, default 60): every 120 s worker-1 and the lead are prompted to run a 20 s
    printing loop (--idle: no prompts). Every minute one sample: the app's RSS, its operator child's
    RSS, and the latest [jg-diag] tick (calls/s, JS lag, every store/model cache entry count).
Writes report.md (PASS / WARN / FAIL / INFO per check), samples.csv and soak.json to the output folder.

The app prints [jg-diag] lines because run.sh puts {"jonggrang.diag":"60"} in its Storage before
launch (app/src/store/diag.ts). nsh has no JS heap API: the cache entry counts stand in for JS heap
growth and RSS comes from /proc. Stdlib only; run with python3 -I.
"""

import csv
import json
import os
import re
import signal
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import e2e  # noqa: E402
from e2e import FlowFail, log, wait_for  # noqa: E402

RSS_FAIL_PCT_H = float(os.environ.get("ROBUST_RSS_FAIL_PCT_H", "20"))
RSS_WARN_PCT_H = float(os.environ.get("ROBUST_RSS_WARN_PCT_H", "2"))
RECOVERY_S = float(os.environ.get("ROBUST_RECOVERY_S", "5"))
SLEEP_S = int(os.environ.get("ROBUST_SLEEP_S", "60"))
# The RSS slope is judged only on samples after the warm-up, and only as FAIL when that window is
# long enough: a few minutes of RSS are mostly allocator noise (±5 MB jumps are normal).
MIN_JUDGE_MIN = 15

# Console lines (not [jg-diag]) that count as an unhandled error.
ERROR_RE = re.compile(r"unhandled|rejection|uncaught|panic|\berror\b", re.I)


# ---------------------------------------------------------------- /proc


def procs():
    out = {}
    for d in os.listdir("/proc"):
        if not d.isdigit():
            continue
        try:
            with open(f"/proc/{d}/stat") as f:
                ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            with open(f"/proc/{d}/cmdline", "rb") as f:
                cmd = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
            out[int(d)] = (ppid, cmd)
        except (OSError, ValueError, IndexError):
            pass
    return out


def tree(root):
    ps = procs()
    res, todo = [], [root]
    while todo:
        p = todo.pop()
        for pid, (pp, cmd) in ps.items():
            if pp == p:
                res.append((pid, cmd))
                todo.append(pid)
    return res


def rss_kb(pid):
    try:
        with open(f"/proc/{pid}/status") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1])
    except OSError:
        pass
    return 0


def slope(xs, ys):
    n = len(xs)
    if n < 2:
        return 0.0
    mx, my = sum(xs) / n, sum(ys) / n
    den = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den if den else 0.0


def mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


# ---------------------------------------------------------------- the run


class FullOperator(e2e.Operator):
    """A full-mode operator connection, only for agent_prompt during the soak."""

    def __init__(self, project):
        self.project = project
        self.n = 0
        self.proc = subprocess.Popen(
            ["jonggrang", "mcp", "--operator", "--mode", "full", "--project", project],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self._rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                 "clientInfo": {"name": "jg-desktop-robust", "version": "1"}})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})


class Robust(e2e.Run):
    def __init__(self, a):
        super().__init__(a)
        self.work = a["work"]
        self.root = a["project"]
        self.minutes = int(a.get("minutes", 60))
        self.idle_soak = bool(a.get("idle"))
        self.applog = os.path.join(self.work, "app.log")
        self.rows = []  # (check, level, detail)
        self.samples = []
        self.full = None
        self.restarts = 0

    # ---- the app process

    def app_pid(self):
        with open(os.path.join(self.work, "app.pid")) as f:
            return int(f.read().strip())

    def operator_children(self):
        return [(pid, cmd) for pid, cmd in tree(self.app_pid()) if "mcp" in cmd and "--operator" in cmd]

    def app_proc(self):
        """The app binary: nsh's `nsh-app-…-linux-host` under `nsh run`, the parent of the
        operator child."""
        for pid, cmd in tree(self.app_pid()):
            argv0 = os.path.basename(cmd.split(" ")[0])
            if argv0.endswith("linux-host") or "linux-app" in argv0:
                return pid
        ps = procs()
        for pid, _ in self.operator_children():
            pp = ps.get(pid, (None,))[0]
            if pp:
                return pp
        return None

    # ---- app.log

    def logpos(self):
        try:
            return os.path.getsize(self.applog)
        except OSError:
            return 0

    def diag(self, since=0):
        out = []
        try:
            with open(self.applog, encoding="utf-8", errors="replace") as f:
                f.seek(since)
                for line in f:
                    i = line.find("[jg-diag] ")
                    if i < 0:
                        continue
                    try:
                        out.append(json.loads(line[i + 10:].strip()))
                    except ValueError:
                        pass
        except OSError:
            pass
        return out

    def console_errors(self, since=0):
        try:
            with open(self.applog, encoding="utf-8", errors="replace") as f:
                f.seek(since)
                return [l.rstrip() for l in f if "[jg-diag]" not in l and ERROR_RE.search(l)]
        except OSError:
            return []

    def conn_states(self, pos):
        return [d["state"] for d in self.diag(pos) if d.get("kind") == "conn"]

    def toasts(self, pos):
        return [d.get("error") for d in self.diag(pos) if d.get("kind") == "toast"]

    # ---- results

    def record(self, name, level, detail):
        log(f"{level} {name}: {detail}")
        self.rows.append((name, level, detail))

    def scenario(self, name, fn):
        t0 = time.time()
        try:
            level, detail = fn()
        except FlowFail as e:
            level, detail = "FAIL", str(e)
        except Exception as e:  # noqa: BLE001 - a script bug still fails the check
            level, detail = "FAIL", f"{type(e).__name__}: {e}"
        self.record(name, level, f"{detail} ({time.time() - t0:.0f}s)")

    # ---- recovery checks

    def s_kill(self, sig):
        def run():
            ops = self.operator_children()
            if not ops:
                raise FlowFail("no operator child under the app")
            pos = self.logpos()
            t0 = time.time()
            for pid, _ in ops:
                os.kill(pid, sig)

            def back():
                states = self.conn_states(pos)
                return "online" in states and states[-1] == "online"
            try:
                wait_for(back, 90, "the connection to be online again", interval=0.25)
                dt = time.time() - t0
            except FlowFail:
                dt = None
            shot = self.scr.shot(f"kill-{sig}-during")
            time.sleep(8)
            shot2 = self.scr.shot(f"kill-{sig}-after")
            toasts = self.toasts(pos)
            new_ops = self.operator_children()
            ok = dt is not None and dt <= RECOVERY_S and not toasts and new_ops
            took = f"{dt:.1f} s" if dt is not None else "never (90 s)"
            return ("PASS" if ok else "FAIL"), (
                f"{len(ops)} operator child(ren) sent {signal.Signals(sig).name}; conn "
                f"{' → '.join(self.conn_states(pos)) or 'no change'}; online again after {took} (limit {RECOVERY_S:g} s); "
                f"toasts {toasts or 'none'}; {len(new_ops)} operator child(ren) now; shots {shot}, {shot2}")
        return run

    def s_team_restart(self):
        pos = self.logpos()
        r = subprocess.run(["jonggrang", "down", "--root", self.root, "--yes"], capture_output=True, text=True, timeout=120)
        if r.returncode != 0:
            raise FlowFail(f"jonggrang down: {r.stderr[-300:]}")
        time.sleep(15)
        shot1 = self.scr.shot("team-down")
        r = subprocess.run(["jonggrang", "up", "--root", self.root, "-s", self.session, "--lead", "claude:haiku",
                            "--workers", "claude:haiku", "--ask", "--no-files", "--no-git", "--no-interactive"],
                           capture_output=True, text=True, timeout=300)
        if r.returncode != 0:
            raise FlowFail(f"jonggrang up: {(r.stderr or r.stdout)[-300:]}")

        def trusting():
            return [a["name"] for a in self.status()["agents"] if self.st(a) == "needs-trust"]
        waiting = []
        try:
            waiting = wait_for(trusting, 90, "a trust prompt", interval=2)
        except FlowFail:
            pass
        if waiting:
            self.scr.click(1219, 80, settle=3)   # the board banner's Trust all
            wait_for(lambda: not trusting(), 60, "trust answered from the app's banner", interval=2)
        time.sleep(10)
        shot2 = self.scr.shot("team-back")
        toasts = self.toasts(pos)
        return ("PASS" if not toasts else "FAIL"), (
            f"down then up; trust prompts {waiting or 'none'} answered from the app banner; conn "
            f"{' → '.join(self.conn_states(pos)) or 'no change'}; toasts {toasts or 'none'}; shots {shot1}, {shot2}")

    def s_sleep(self):
        pid = self.app_proc()
        if not pid:
            raise FlowFail("no app process")
        pos = self.logpos()
        os.kill(pid, signal.SIGSTOP)
        try:
            time.sleep(SLEEP_S)
        finally:
            os.kill(pid, signal.SIGCONT)
        t0 = time.time()
        dropped = back = None
        shot1 = None
        while time.time() - t0 < 30:
            states = self.conn_states(pos)
            if dropped is None and any(s != "online" for s in states):
                dropped = time.time()
            if dropped is not None and back is None and states and states[-1] == "online":
                back = time.time()
            if shot1 is None and time.time() - t0 >= 3:
                shot1 = self.scr.shot("wake-3s")
            time.sleep(0.25)
        shot2 = self.scr.shot("wake-30s")
        states = self.conn_states(pos)
        toasts = self.toasts(pos)
        window = bool(self.scr.app_window())
        if dropped is None:
            recovery, how = 0.0, "stayed online"
        elif back is None:
            recovery, how = None, f"{' → '.join(states)}, not online 30 s after SIGCONT"
        else:
            recovery, how = back - t0, f"{' → '.join(states)}, online {back - t0:.1f} s after SIGCONT"
        ok = window and not toasts and recovery is not None and recovery <= RECOVERY_S
        return ("PASS" if ok else "FAIL"), (
            f"SIGSTOP app {pid} for {SLEEP_S} s, then SIGCONT; conn {how} (limit {RECOVERY_S:g} s); "
            f"window {'there' if window else 'gone'}; toasts {toasts or 'none'}; shots {shot1}, {shot2}")

    # ---- soak

    def prompt(self, agent, text):
        if self.full is None:
            self.full = FullOperator(self.project)
        try:
            self.full.call("agent_prompt", agent=agent, text=text)
            return True
        except FlowFail as e:
            log(f"prompt {agent}: {e}")
            return "no pane" not in str(e)

    def restart_worker(self):
        """An idle worker with no task leaves the team (its pane goes) within a minute or two."""
        r = subprocess.run(["jonggrang", "agent", "restart", "--root", self.root, "worker-1"],
                           capture_output=True, text=True, timeout=120)
        log(f"worker-1 gone: restart rc={r.returncode} {(r.stdout + r.stderr)[-200:]}")
        self.restarts += 1
        time.sleep(20)

    def sample(self, el, pos):
        pid = self.app_proc()
        ops = self.operator_children()
        ticks = [d for d in self.diag(pos) if d.get("kind") == "tick"]
        tick = ticks[-1] if ticks else {}
        s = {"t_s": round(el), "rss_kb": rss_kb(pid) if pid else None,
             "op_rss_kb": sum(rss_kb(p) for p, _ in ops), "ops": len(ops),
             "calls_per_sec": tick.get("callsPerSec"), "lag_max_ms": (tick.get("lag") or {}).get("max"),
             "lag_p95_ms": (tick.get("lag") or {}).get("p95"), "conn": tick.get("conn")}
        for k, v in (tick.get("sizes") or {}).items():
            s[k] = v
        self.samples.append(s)
        self.write_csv()
        log(f"soak t={s['t_s']}s rss={s['rss_kb']} kB op={s['op_rss_kb']} kB calls/s={s['calls_per_sec']}")

    def write_csv(self):
        keys = []
        for s in self.samples:
            keys += [k for k in s if k not in keys]
        with open(os.path.join(self.out, "samples.csv"), "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=keys)
            w.writeheader()
            w.writerows(self.samples)

    def soak(self):
        pos = self.logpos()
        t0 = time.time()
        rounds, next_prompt = 0, 0.0
        while True:
            el = time.time() - t0
            if el >= self.minutes * 60:
                break
            if el >= next_prompt and not self.idle_soak:
                rounds += 1
                text = (f"Soak step {rounds}: run this command, then reply with one word, DONE{rounds}. "
                        f"Do not create tasks. python3 -c 'import time\nfor i in range(20): "
                        f"print(\"soak\", {rounds}, i, flush=True); time.sleep(1)'")
                for target in ("worker-1", "lead"):
                    if not self.prompt(target, text) and target == "worker-1":
                        self.restart_worker()
                        self.prompt(target, text)
                next_prompt = el + 120
            self.sample(el, pos)
            time.sleep(max(0.0, 60 - (time.time() - t0 - el)))
        self.sample(time.time() - t0, pos)
        with open(os.path.join(self.out, "soak.json"), "w") as f:
            json.dump({"minutes": self.minutes, "idle": self.idle_soak, "rounds": rounds, "restarts": self.restarts,
                       "samples": self.samples, "diag": self.diag(pos)}, f, indent=1)
        self.judge_soak(pos, rounds)

    def judge_soak(self, pos, rounds):
        s = [x for x in self.samples if x["rss_kb"]]
        n = len(s)
        mode = "idle (no prompts)" if self.idle_soak else f"busy ({rounds} prompt rounds to worker-1 and the lead, {self.restarts} worker restarts)"
        if n < 3:
            self.record("soak: RSS", "FAIL", f"only {n} RSS samples")
            return
        # First vs last 10 min (a third of the run when it is shorter).
        win = max(1, min(10, n // 3))
        first, last = s[:win], s[-win:]
        rf, rl = mean([x["rss_kb"] for x in first]), mean([x["rss_kb"] for x in last])
        warm = 10 if self.minutes >= 30 else 1
        post = [x for x in s if x["t_s"] >= warm * 60] or s
        k = slope([x["t_s"] / 60 for x in post], [x["rss_kb"] for x in post])
        pct_h = k * 60 / mean([x["rss_kb"] for x in post]) * 100
        span = (post[-1]["t_s"] - post[0]["t_s"]) / 60
        rss_txt = (f"{mode}, {self.minutes} min. App RSS {s[0]['rss_kb'] / 1024:.1f} → {s[-1]['rss_kb'] / 1024:.1f} MB; "
                   f"first-{win}-min mean {rf / 1024:.1f} MB, last-{win}-min mean {rl / 1024:.1f} MB ({(rl - rf) / 1024:+.1f} MB); "
                   f"slope after a {warm}-min warm-up {k:+.0f} kB/min = {pct_h:+.1f} %/h over {span:.0f} min "
                   f"(FAIL > {RSS_FAIL_PCT_H:g} %/h, WARN > {RSS_WARN_PCT_H:g} %/h). Operator child "
                   f"{s[0]['op_rss_kb'] / 1024:.1f} → {s[-1]['op_rss_kb'] / 1024:.1f} MB")
        if span < MIN_JUDGE_MIN:
            level = "INFO"
            rss_txt += f". Too short to judge (needs {MIN_JUDGE_MIN} min after the warm-up)"
        elif pct_h > RSS_FAIL_PCT_H:
            level = "FAIL"
        elif pct_h > RSS_WARN_PCT_H:
            level = "WARN"
            rss_txt += (". Known: the native host grows about 0.38 MB/min (~5 %/h) under a busy team while every "
                        "JS cache stays flat (design/stable/ROBUSTNESS.md)")
        else:
            level = "PASS"
        self.record("soak: RSS growth", level, rss_txt)

        # JS caches (entry counts) after the warm-up: first vs last window.
        keys = [k for k in post[0] if "." in k and (k.startswith("store.") or k.startswith("model."))]
        w2 = max(1, min(10, len(post) // 3))
        grew = []
        flat = []
        for key in keys:
            a = mean([x.get(key) or 0 for x in post[:w2]])
            b = mean([x.get(key) or 0 for x in post[-w2:]])
            (grew if b > a * 1.5 and b - a >= 10 else flat).append(f"{key} {a:.0f}→{b:.0f}")
        self.record("soak: JS cache entry counts", "WARN" if grew else "PASS",
                    f"grew: {', '.join(grew)}" if grew else f"flat after the warm-up ({len(keys)} counts)"
                    if keys else "no [jg-diag] ticks with sizes")

        cps = [x["calls_per_sec"] for x in post if x["calls_per_sec"] is not None]
        lag = [x["lag_max_ms"] for x in post if x["lag_max_ms"] is not None]
        p95 = [x["lag_p95_ms"] for x in post if x["lag_p95_ms"] is not None]
        if cps:
            self.record("soak: calls/s and JS lag", "INFO",
                        f"calls/s mean {mean(cps):.2f} (first {mean(cps[:w2]):.2f}, last {mean(cps[-w2:]):.2f}, max {max(cps)}); "
                        f"JS lag max {max(lag, default=0)} ms, p95 max {max(p95, default=0)} ms")

    # ---- whole-run checks

    def judge_log(self):
        toasts = self.toasts(0)
        errs = self.console_errors(0)
        bg = {}
        for d in self.diag(0):
            if d.get("kind") == "background":
                e = re.sub(r"/\S+candi\.sock", "<sock>", str(d.get("error")))[:160]
                bg[e] = bg.get(e, 0) + 1
        self.record("app log: no toasts, console errors or unhandled rejections", "FAIL" if toasts or errs else "PASS",
                    f"toasts {len(toasts)}, console error lines {len(errs)}"
                    + (f": {'; '.join(errs[:5])[:600]}" if errs else ""))
        self.record("app log: background errors (quiet, no toast)", "INFO",
                    "; ".join(f"{c}× {e}" for e, c in sorted(bg.items(), key=lambda x: -x[1])[:8]) or "none")

    def write_report(self):
        meta = self.a["meta"]
        counts = {lv: sum(1 for _, l, _ in self.rows if l == lv) for lv in ("PASS", "WARN", "FAIL", "INFO")}
        lines = [f"# Robustness run {meta['stamp']}", "",
                 f"**{counts['FAIL']} FAIL, {counts['WARN']} WARN, {counts['PASS']} PASS** ({counts['INFO']} INFO).", "",
                 "| Item | Value |", "|---|---|"]
        lines += [f"| {k} | {v} |" for k, v in meta["table"]]
        lines += ["", "## Checks", "", "| Check | Result | Detail |", "|---|---|---|"]
        for num, title, ok, dt, detail, _ in self.results:
            lines.append(f"| flow {num}: {title} | {'PASS' if ok else 'FAIL'} | {detail.replace('|', '/')} ({dt:.0f}s) |")
        for n, lv, d in self.rows:
            lines.append(f"| {n} | {lv if lv != 'FAIL' else '**FAIL**'} | {d.replace('|', '/')} |")
        lines += ["", f"Samples: [samples.csv](samples.csv) (one a minute), [soak.json](soak.json) (samples + every diag line).",
                  "", "## Console error lines (not [jg-diag])", "", "```"]
        lines += [l[:300] for l in self.console_errors(0)[-40:]] or ["none"]
        lines += ["```"]
        with open(os.path.join(self.out, "report.md"), "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        return counts["FAIL"] == 0 and all(r[2] for r in self.results)


def main():
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    a = json.loads(sys.argv[1])
    r = Robust(a)
    ok = False
    try:
        r.flow(1, "connect + open project", r.f1_connect)
        if r.results[-1][2]:
            first = r.toasts(0)
            r.record("first open: no connection toast", "FAIL" if first else "PASS", f"toasts since launch: {first or 'none'}")
            if not a.get("idle"):
                time.sleep(90)   # let the team settle after First run
                r.scenario("recovery: operator child KILLed", r.s_kill(signal.SIGKILL))
                time.sleep(20)
                r.scenario("recovery: operator child TERMed (upgrade restart)", r.s_kill(signal.SIGTERM))
                time.sleep(20)
                r.scenario("recovery: team stopped and started", r.s_team_restart)
                time.sleep(20)
                r.scenario(f"recovery: sleep/wake (SIGSTOP {SLEEP_S} s)", r.s_sleep)
            r.soak()
            r.judge_log()
    finally:
        try:
            ok = r.write_report()
        finally:
            r.op.close()
            if r.full:
                r.full.close()
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
