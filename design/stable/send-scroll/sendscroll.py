#!/usr/bin/env python3
"""send-scroll-jump real-host driver (scripts/e2e-real/run.sh --driver this file).

Flow 1 of e2e.py (First run, open the throwaway project, Trust all), then for each worker (a claude
and a pi agent): open its Conversation, send five messages from the composer and record, from
0.5 s before each Return to 6 s after it,
  - every Conversation scroll event the app logs (`[jg-scroll] <ms> <agent> y= h= vh= n=`, on when
    the app starts with Storage jonggrang.scrollTrace = "1", run.sh E2E_STORAGE), and
  - screen captures of the Conversation at ~20 fps (gray, quarter size) to catch a frame that
    shows other content (a jump to the top and back) even when no scroll event says so.
A jump: a scroll event whose viewport bottom is more than 40 pt above the content's end, or whose
offset went down by more than 40 pt, while the view was at the end before the send; or a frame
that differs from both neighbours while they match each other (a flash).
Writes report.md, trace.csv, frames.csv and a few PNGs into the run's output folder.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "scripts", "e2e-real"))
import e2e  # noqa: E402

# The Conversation's region in the 1280x800 window (sidebar left, rail right), quartered.
CX, CY, CW, CH = 300, 70, 600, 560
SW, SH = CW // 4, CH // 4
# SEND_SCROLL_SENDS: sends per agent; SEND_SCROLL_LONG=1: odd sends ask for a long reply, so the
# Conversation far exceeds the viewport (the follow then has real content growth to keep up with).
SENDS = int(os.environ.get("SEND_SCROLL_SENDS", "5"))
LONG = os.environ.get("SEND_SCROLL_LONG") == "1"
TRACE = re.compile(r"\[jg-scroll\] (\d+) (\S+) y=([\d.-]+) h=([\d.-]+) vh=([\d.-]+) n=(\d+)")


class Frames(threading.Thread):
    """Captures the Conversation region as fast as `import` allows (aim 20 fps) until stopped."""

    def __init__(self, scr):
        super().__init__(daemon=True)
        self.scr = scr
        self.frames = []  # (ms, bytes)
        self.halt = threading.Event()

    def run(self):
        while not self.halt.is_set():
            t0 = time.time()
            r = subprocess.run(["import", "-window", "root", "-crop", f"{CW}x{CH}+{CX}+{CY}", "-resize", f"{SW}x{SH}!",
                                "-colorspace", "gray", "-depth", "8", "gray:-"], env=self.scr.env, capture_output=True)
            if r.returncode == 0 and len(r.stdout) >= SW * SH:
                self.frames.append((int(t0 * 1000), r.stdout[: SW * SH]))
            time.sleep(max(0.0, 0.05 - (time.time() - t0)))


def diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


def save_png(frame, path):
    subprocess.run(["convert", "-size", f"{SW}x{SH}", "-depth", "8", "gray:-", path], input=frame, check=False)


def trace_lines(app_log, start):
    """[jg-scroll] lines of app.log from byte `start` on."""
    try:
        with open(app_log, "rb") as f:
            f.seek(start)
            text = f.read().decode("utf-8", "replace")
    except OSError:
        return []
    out = []
    for m in TRACE.finditer(text):
        out.append((int(m.group(1)), m.group(2), float(m.group(3)), float(m.group(4)), float(m.group(5)), int(m.group(6))))
    return out


def log_size(app_log):
    try:
        return os.path.getsize(app_log)
    except OSError:
        return 0


class SendScroll:
    def __init__(self, a):
        self.a = a
        self.run = e2e.Run(a)
        self.out = a["out"]
        self.app_log = os.path.join(a["work"], "app.log")
        self.rows = []  # per send: dict
        self.trace_csv = open(os.path.join(self.out, "trace.csv"), "w")
        self.trace_csv.write("agent,send,ms_from_send,y,content_h,viewport_h,items,gap_to_end\n")
        self.frames_csv = open(os.path.join(self.out, "frames.csv"), "w")
        self.frames_csv.write("agent,send,ms_from_send,diff_prev,flash\n")

    def wait_idle(self, name, timeout=240):
        def ok():
            ag = self.run.agent(name)
            return self.run.st(ag) in ("idle", "waiting", "done")
        e2e.wait_for(ok, timeout, f"{name} to be idle", interval=2)

    def send(self, agent, i, text, hold=6):
        scr = self.run.scr
        frames = Frames(scr)
        start = log_size(self.app_log)
        frames.start()
        time.sleep(0.5)
        scr.click(600, 723, settle=0.2)
        scr.type(text, settle=0.2)
        t_send = int(time.time() * 1000)
        scr.x("key", "Return")
        time.sleep(hold)
        frames.halt.set()
        frames.join(2)
        tr = trace_lines(self.app_log, start)
        # At the end before the send: the last trace event before Return (else assume it was).
        before = [t for t in tr if t[0] < t_send and t[1] == agent]
        at_end_before = not before or (before[-1][3] - (before[-1][2] + before[-1][4])) <= 24
        jumps = []
        last_y = before[-1][2] if before else None
        for ms, ag, y, h, vh, n in tr:
            if ag != agent:
                continue
            gap = h - (y + vh)
            self.trace_csv.write(f"{agent},{i},{ms - t_send},{y:.1f},{h:.1f},{vh:.1f},{n},{gap:.1f}\n")
            if ms >= t_send and at_end_before:
                if gap > 40:
                    jumps.append(f"t+{ms - t_send} ms: {gap:.0f} pt above the end (y={y:.0f}, h={h:.0f})")
                elif last_y is not None and y < last_y - 40:
                    jumps.append(f"t+{ms - t_send} ms: offset went up {last_y - y:.0f} pt (y={y:.0f})")
            last_y = y
        fr = frames.frames
        flashes = []
        for k in range(len(fr)):
            d_prev = diff(fr[k][1], fr[k - 1][1]) if k else 0.0
            flash = False
            if 0 < k < len(fr) - 1:
                d_next = diff(fr[k][1], fr[k + 1][1])
                d_nb = diff(fr[k - 1][1], fr[k + 1][1])
                flash = d_prev > 12 and d_next > 12 and d_nb < 4
            if flash:
                flashes.append(f"t+{fr[k][0] - t_send} ms")
                base = os.path.join(self.out, f"flash-{agent}-{i}-{k:03d}")
                save_png(fr[k - 1][1], base + "-a.png")
                save_png(fr[k][1], base + "-b.png")
                save_png(fr[k + 1][1], base + "-c.png")
            self.frames_csv.write(f"{agent},{i},{fr[k][0] - t_send},{d_prev:.2f},{int(flash)}\n")
        if fr:
            save_png(fr[-1][1], os.path.join(self.out, f"after-{agent}-{i}.png"))
        fps = (len(fr) - 1) / ((fr[-1][0] - fr[0][0]) / 1000) if len(fr) > 1 else 0
        self.rows.append({
            "agent": agent, "i": i, "events": sum(1 for t in tr if t[1] == agent), "frames": len(fr), "fps": fps,
            "at_end": at_end_before, "jumps": jumps, "flashes": flashes,
        })
        e2e.log(f"{agent} send {i}: {len(jumps)} jump(s), {len(flashes)} flash(es), {len(fr)} frames at {fps:.1f} fps")

    def agent_flow(self, agent, harness):
        self.wait_idle(agent)
        self.run.open_agent(agent)
        time.sleep(3)
        self.run.scr.shot(f"{agent}-open")
        for i in range(1, SENDS + 1):
            if LONG and i % 2:
                text = f"Reply with a numbered list of 25 short lines, line k being: pong{i} line k. No tools."
            else:
                text = f"Reply with only the word pong{i}, nothing else."
            self.send(agent, i, text, hold=20 if LONG and i % 2 else 6)
            try:
                self.wait_idle(agent, timeout=90)
            except e2e.FlowFail as e:
                e2e.log(f"{agent}: {e}")
        self.run.scr.shot(f"{agent}-after")
        return f"{agent} ({harness}): {SENDS} sends", None

    def main(self):
        ok = True
        try:
            self.run.flow(1, "connect + open project", self.run.f1_connect)
            if not self.run.results[-1][2]:
                return False
            self.run.flow(2, f"worker-1 (claude): {SENDS} sends", lambda: self.agent_flow("worker-1", "claude"))
            self.run.flow(3, f"worker-2 (pi): {SENDS} sends", lambda: self.agent_flow("worker-2", "pi"))
        finally:
            self.trace_csv.close()
            self.frames_csv.close()
            self.run.op.close()
            ok = self.report()
        return ok

    def report(self):
        m = self.a["meta"]
        bad = [r for r in self.rows if r["jumps"] or r["flashes"]]
        lines = [f"# send-scroll real-host run {m['stamp']}", ""]
        for k, v in m["table"]:
            lines.append(f"- {k}: {v}")
        lines += ["", "## Flows", ""]
        for num, title, passed, _dt, detail, *_ in self.run.results:
            lines.append(f"- {num} {title}: {'PASS' if passed else 'FAIL'} {detail or ''}")
        lines += ["", "## Sends", "", "| Agent | Send | At end before | Scroll events | Frames (fps) | Jumps | Flash frames |", "|---|---|---|---|---|---|---|"]
        for r in self.rows:
            lines.append(f"| {r['agent']} | {r['i']} | {'yes' if r['at_end'] else 'no'} | {r['events']} | {r['frames']} ({r['fps']:.1f}) | "
                         f"{'; '.join(r['jumps']) or 'none'} | {', '.join(r['flashes']) or 'none'} |")
        lines += ["", f"**Result: {len(bad)} of {len(self.rows)} sends jumped.**", "",
                  "trace.csv: every scroll event (gap_to_end > 0: the viewport's bottom is above the content's end). "
                  "frames.csv: each captured frame's mean difference from the one before; flash-*.png: a frame unlike both neighbours.", ""]
        with open(os.path.join(self.out, "report.md"), "w") as f:
            f.write("\n".join(lines))
        print(self.a["session"])
        return all(r[2] for r in self.run.results) and not bad


if __name__ == "__main__":
    import signal
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    sys.exit(0 if SendScroll(json.loads(sys.argv[1])).main() else 1)
