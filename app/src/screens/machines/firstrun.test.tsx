// First run / connect (v4 §3.6): the checklist model, and the screen over the mock store (firstrun.entry.tsx).
import { expect, open, test } from "nsh/test";
import type { ConnState, Machine, Project } from "../../store";
import { canOpen, checklist, defaultProject, lastUsed, loginFix, partialFailures, teamHarnesses, type CheckInput } from "../firstrun";

const ENTRY = "./firstrun.entry.tsx";
const joined = (app: { texts(s?: string | null): string[] }, sel: string) => app.texts(sel).join(" ");

const LOCAL: Machine = { name: "This computer", id: "local", ticket: "", mode: "control", added: 0, transport: "local", kind: "local", store: "app" };
const SSH: Machine = { name: "box", id: "ssh:me@box", ticket: "me@box", mode: "control", added: 0, transport: "ssh", kind: "ssh", target: "me@box", store: "app" };
const P = (name: string, running = true, last_used = 0): Project => ({ name, path: `/code/${name}`, running, last_used });
const base = (over: Partial<CheckInput> = {}): CheckInput => ({
  machine: LOCAL,
  conn: { state: "online", machine: "This computer", project: null, transport: "local" },
  host: { host: "thinkpad", version: "0.49.0", os: "linux", arch: "x86_64", paired_devices: [] },
  hostLoading: false,
  hostUnsupported: false,
  latencyMs: 2,
  projects: [P("app"), P("api")],
  chosen: "app",
  logins: [],
  skipped: [],
  ...over,
});
const states = (i: CheckInput) => checklist(i).map((s) => s.state).join(" ");
const conn = (c: Partial<ConnState>): ConnState => ({ state: "offline", machine: "box", project: null, ...c });

test("model: all green when reachable, jonggrang found, a project chosen", () => {
  const s = checklist(base());
  expect(s.map((x) => x.state).join(" ")).toBe("ok ok ok ok");
  expect(s[0].detail).toBe("local socket · 2 ms");
  expect(s[1].detail).toBe("0.49.0");
  expect(s[2].detail).toBe("app");
  expect(s[3].detail).toBe("no agents yet");
  expect(canOpen(s)).toBe(true);
});

test("model: connecting spins, later steps wait; ssh failures say why and how to fix", () => {
  expect(states(base({ machine: SSH, conn: conn({ state: "connecting" }) }))).toBe("running pending pending pending");
  const auth = checklist(base({ machine: SSH, conn: conn({ reason: "[ssh_auth] ssh me@box: login refused" }) }));
  expect(auth[0].state).toBe("error");
  expect(auth[0].fix).toBe("ssh-copy-id me@box");
  expect(canOpen(auth)).toBe(false);
  // jonggrang missing: the host was reached, jonggrang fails with the install command.
  const missing = checklist(base({ machine: SSH, conn: conn({ reason: "[jonggrang_missing] not installed" }) }));
  expect(missing.map((x) => x.state).join(" ")).toBe("ok error pending pending");
  expect(missing[1].fix).toContain("install.sh");
  // Stopped over ssh: attach --remote (API gap 30).
  const stopped = checklist(base({ machine: SSH, conn: conn({ state: "stopped" }) }));
  expect(stopped[1].fix).toBe("jonggrang attach --remote me@box");
  // No local jonggrang at all.
  const none = checklist(base({ machine: null, localMissing: true }));
  expect(none.map((x) => x.state).join(" ")).toBe("ok error pending pending");
});

test("model: projects listed, none, or not chosen; older host without host_info", () => {
  expect(checklist(base({ projects: null }))[2].state).toBe("running");
  const empty = checklist(base({ projects: [] }));
  expect(empty[2].state).toBe("warn");
  expect(empty[2].fix).toContain("jonggrang up");
  expect(checklist(base({ chosen: null }))[2].state).toBe("pending");
  const old = checklist(base({ host: null, hostUnsupported: true }));
  expect(old[1].state).toBe("ok");
  expect(old[1].detail).toContain("not reported");
  expect(checklist(base({ host: null, hostLoading: true }))[1].state).toBe("running");
  expect(defaultProject([P("a", false, 9), P("b", true, 1), P("c", true, 5)], null)).toBe("c");
  expect(defaultProject([P("a"), P("b")], "b")).toBe("b");
});

test("model: logins: unknown is not a failure; a partial failure offers Continue without", () => {
  const unknown = checklist(base({ logins: [{ harness: "claude", state: "unknown" }] }));
  expect(unknown[3].state).toBe("ok");
  expect(unknown[3].fix).toBe("claude");
  const pi = base({ logins: [{ harness: "claude", state: "ok" }, { harness: "pi", state: "logged_out" }] });
  const s = checklist(pi);
  expect(s[3].state).toBe("warn");
  expect(s[3].fix).toBe("pi");
  expect(s[3].fixNote).toBe("# then type /login");
  expect(s[3].line).toContain("Claude agents work now");
  expect(partialFailures(pi)).toEqual(["pi"]);
  expect(canOpen(s)).toBe(true);
  expect(checklist({ ...pi, skipped: ["pi"] })[3].state).toBe("ok");
  // Only one harness and it fails: an error, nothing to continue with.
  const alone = base({ logins: [{ harness: "pi", state: "logged_out" }] });
  expect(checklist(alone)[3].state).toBe("error");
  expect(partialFailures(alone)).toEqual([]);
  expect(canOpen(checklist(alone))).toBe(false);
  expect(teamHarnesses([{ kind: "claude" }, { harness: "pi" }, { kind: "Claude" }, {}])).toEqual(["claude", "pi"]);
  expect(loginFix("codex").fix).toBe("codex login");
  expect(lastUsed(1000, 1000_000 + 7200_000)).toBe("2h ago");
});

test("desktop first run: this computer by default, no jonggrang → install fix; found → checks pass, pick a project, open", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:firstrun-title");
  expect(joined(app, "id:firstrun-title")).toBe("Connect a machine");
  expect(app.shows("id:firstrun-tile-local")).toBe(true);
  expect(app.shows("id:firstrun-tile-ssh")).toBe(true);
  expect(app.shows("id:firstrun-tile-pair")).toBe(true);
  expect(app.layout("id:firstrun-card")!.width).toBeLessThan(601);
  // No local jonggrang yet: reachable, jonggrang not found, with the install command and Copy / Run in terminal.
  await app.waitFor("id:firstrun-step-jonggrang-fix");
  expect(joined(app, "id:firstrun-step-jonggrang-fix-cmd")).toContain("install.sh");
  await app.press("id:firstrun-step-jonggrang-run");
  expect(joined(app, "id:harness-ran")).toContain("install.sh");
  expect(app.shows("id:firstrun-step-jonggrang-copy")).toBe(true);
  // Recent lists the saved machines (not the unsaved built-in one).
  expect(app.shows("id:firstrun-recent-devbox")).toBe(true);
  expect(joined(app, "id:firstrun-recent-devbox-state")).toBe("offline");
  // Open app waits for the checks.
  expect(app.enabled("id:firstrun-open")).toBe(false);

  // jonggrang appears; Re-check connects and every step goes green.
  await app.press("id:harness-local");
  await app.press("id:firstrun-recheck");
  await app.waitFor("id:firstrun-projects");
  await app.waitFor("id:firstrun-project-app-chosen");
  expect(joined(app, "id:firstrun-step-reachable-detail")).toContain("ms");
  expect(joined(app, "id:firstrun-step-jonggrang-detail")).toContain("0.48");
  expect(joined(app, "id:firstrun-step-project-detail")).toBe("app");
  await app.waitFor("id:firstrun-project-app-count");
  expect(joined(app, "id:firstrun-project-app-count")).toContain("agents");
  // Agent logins: the harnesses of the team, sign-in unknown (API gap), with the login command.
  await app.waitFor("id:firstrun-login-claude");
  expect(joined(app, "id:firstrun-login-claude")).toContain("sign-in unknown");
  expect(app.shows("id:firstrun-step-logins-fix")).toBe(true);
  // Pick another project inline, then open.
  await app.press("id:firstrun-project-docs");
  expect(joined(app, "id:firstrun-step-project-detail")).toBe("docs");
  await app.press("id:firstrun-open");
  expect(joined(app, "id:harness-current")).toBe("project:This computer:docs");
});

test("desktop first run: SSH tile shows the ssh form; a missing jonggrang on the host is a failed step", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.press("id:firstrun-tile-ssh");
  await app.waitFor("id:ssh-setup");
  await app.type("id:ssh-target", "me@nojg");
  await app.press("id:ssh-connect");
  await app.waitFor("id:firstrun-step-jonggrang-fix");
  expect(joined(app, "id:firstrun-step-reachable-glyph")).toBe("✓");
  expect(joined(app, "id:firstrun-step-jonggrang-glyph")).toBe("✗");
  expect(joined(app, "id:firstrun-checks-host")).toContain("me@nojg");
  // Another host brings the form back.
  await app.press("id:firstrun-ssh-change");
  expect(app.shows("id:ssh-setup")).toBe(true);
});
