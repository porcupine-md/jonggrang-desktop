// First run on 0.50 store data: agent logins from harness_status (installed, logged in or
// unknown), "jonggrang found" with host_info's path; a 0.49 host keeps the old checks (every
// sign-in unknown, the locally found path). Model cases live in ../machines/firstrun.test.tsx.
import { expect, open, test } from "nsh/test";
import type { HostInfo, Machine, Project } from "../../store";
import { checklist, distinctParent, harnessLogins, loginText, newProjectCommand, newProjectName, type CheckInput } from "./model";

const DESK = { width: 1200, height: 900, platform: "linux" as const };
type App = Awaited<ReturnType<typeof open>>;
const text = (app: App, sel: string) => app.texts(sel).join(" ");

test("model: host_info's path wins over the local lookup; a 0.49 host keeps the local one", () => {
  const m: Machine = { name: "m", id: "m", ticket: "", mode: "control", added: 0, transport: "local", kind: "local", store: "app" };
  const on: CheckInput = {
    machine: m,
    conn: { state: "online", machine: "m", project: null },
    host: null,
    hostLoading: false,
    hostUnsupported: false,
    latencyMs: null,
    projects: [],
    chosen: null,
    logins: [],
    skipped: [],
    jonggrangPath: "/home/me/.local/bin/jonggrang",
  };
  const v50: HostInfo = { host: "t", version: "0.50.0", os: "linux", arch: "x86_64", paired_devices: [], path: "/usr/local/bin/jonggrang" };
  expect(checklist({ ...on, host: v50 })[1].detail).toBe("0.50.0 · /usr/local/bin/jonggrang");
  expect(checklist({ ...on, host: { ...v50, version: "0.49.0", path: null } })[1].detail).toBe("0.49.0 · ~/.local/bin/jonggrang");
  expect(harnessLogins(["claude"], null)[0].state).toBe("unknown");
});

test("0.50 host: logins from harness_status, jonggrang path from host_info; Re-check re-reads sign-ins", async () => {
  const app = await open("./firstrun050.entry.tsx", DESK);
  await app.waitFor("id:firstrun-login-claude");
  await app.waitUntil(() => text(app, "id:firstrun-step-jonggrang-detail") === "0.50.0 · /usr/local/bin/jonggrang");
  expect(text(app, "id:firstrun-login-claude")).toContain("signed in");
  // 0.54 logged_in_source: where the login was found (never a value).
  expect(text(app, "id:firstrun-login-claude")).toContain("signed in · credential file");
  // pi can't say (logged_in "unknown"): not a failure, with its login command.
  expect(text(app, "id:firstrun-login-pi")).toContain("sign-in unknown");
  expect(app.enabled("id:firstrun-open")).toBe(true);
  // pi signs out: the step warns (claude still works) with pi's login command.
  await app.press("id:hook-pi-out");
  await app.press("id:firstrun-recheck");
  await app.waitUntil(() => text(app, "id:firstrun-login-pi").includes("not logged in"));
  expect(app.shows("id:firstrun-step-logins-glyph-circle-alert")).toBe(true);
  expect(text(app, "id:firstrun-step-logins-fix-cmd")).toContain("pi");
  expect(app.enabled("id:firstrun-open")).toBe(true);
});

test("0.49 host: every sign-in unknown, jonggrang found with the locally found path", async () => {
  const app = await open("./firstrun049.entry.tsx", DESK);
  await app.waitFor("id:firstrun-login-claude");
  expect(text(app, "id:firstrun-login-claude")).toContain("sign-in unknown");
  expect(text(app, "id:firstrun-login-pi")).toContain("sign-in unknown");
  await app.waitFor("id:firstrun-step-jonggrang-detail");
  expect(text(app, "id:firstrun-step-jonggrang-detail")).toContain("~/.local/bin/jonggrang");
  expect(text(app, "id:firstrun-step-jonggrang-detail")).not.toContain("/usr/local/bin");
});

test("v6 F9: the project just started is first and chosen, running/stopped shown, twins told apart, New project…", async () => {
  const app = await open("./firstrunNewest.entry.tsx", DESK);
  await app.waitFor("id:firstrun-project-tally-chosen");
  expect(text(app, "id:firstrun-step-project-detail")).toBe("tally");
  expect(text(app, "id:firstrun-project-tally-state")).toContain("running");
  expect(app.texts("id:firstrun-project-feat-test-state").join(" ")).toContain("stopped");
  expect(app.texts("id:firstrun-project-feat-test-where")).toEqual(["a/", "b/"]);
  // Newest first: tally above app (running, no recorded use) above the stopped twins.
  // (The first "tally" is the step's detail; then the rows in order.)
  const rows = app.texts().filter((t) => ["tally", "app", "feat-test"].includes(t));
  expect(rows).toEqual(["tally", "tally", "app", "feat-test", "feat-test"]);
  // BB-28: choosing a row shifts nothing: its count and state stay where the other rows' are.
  const stateX = (p: string) => app.layout(`id:firstrun-project-${p}-state`)!.x;
  const before = { tally: stateX("tally"), app: stateX("app") };
  expect(before.app).toBe(before.tally);
  await app.press("id:firstrun-project-app");
  await app.waitFor("id:firstrun-project-app-chosen");
  expect(stateX("app")).toBe(before.app);
  expect(stateX("tally")).toBe(before.tally);
  // New project…: a folder name builds the command (bad names: the model test above).
  await app.press("id:firstrun-project-new");
  expect(app.shows("id:firstrun-new-cmd")).toBe(false);
  await app.type("id:firstrun-new-name", "my-app");
  await app.waitFor("id:firstrun-new-cmd");
  expect(text(app, "id:firstrun-new-cmd")).toBe('$ cd "$(jonggrang projects new my-app)" && jonggrang up');
  expect(app.enabled("id:firstrun-open")).toBe(true);
});

test("model v6 F9: twins told apart by the folder above; New project's name check and command", () => {
  const P = (name: string, path: string): Project => ({ name, path, running: false });
  const a = P("feat-test", "/home/me/work/feat-test");
  const b = P("feat-test", "/tmp/feat-test");
  const c = P("feat-test", "/home/me/play/work/feat-test");
  expect(distinctParent(a, [a, b])).toBe("work/");
  expect(distinctParent(b, [a, b])).toBe("tmp/");
  expect(distinctParent(a, [a, b, c])).toBe("~/work/");
  expect(distinctParent(c, [a, b, c])).toBe("play/work/");
  expect(distinctParent(P("solo", "/x/solo"), [a, P("solo", "/x/solo")])).toBe(null);
  expect(newProjectName(" my-app ")).toEqual({ name: "my-app", error: null });
  expect(newProjectName("").name).toBe(null);
  expect(newProjectName("a/b").error).toContain("folder name");
  expect(newProjectName("a;rm").error).not.toBe(null);
  expect(newProjectCommand("my-app")).toBe('cd "$(jonggrang projects new my-app)" && jonggrang up');
});

test("0.54: login source words (file / env key, never a value); an older host shows none", () => {
  const logins = harnessLogins(["claude", "codex", "pi", "opencode"], [
    { harness: "claude", installed: true, logged_in: true, logged_in_source: "credential_file" },
    { harness: "codex", installed: true, logged_in: true, logged_in_source: "env" },
    { harness: "pi", installed: true, logged_in: false, logged_in_source: "none" },
    { harness: "opencode", installed: true, logged_in: true },
  ]);
  expect(logins.map(loginText)).toEqual([
    "claude signed in · credential file",
    "codex signed in · env key",
    "pi not logged in",
    "opencode signed in",
  ]);
});

test("0.54: a startup failure (jonggrang_error) shows its message and hint on jonggrang found", () => {
  const m: Machine = { name: "box", id: "box", ticket: "", mode: "control", added: 0, transport: "ssh", kind: "ssh", target: "me@box", store: "app" } as Machine;
  const base: CheckInput = {
    machine: m,
    conn: { state: "offline", machine: "box", project: null, reason: "[startup] not_running: candi is not running in session main (hint: run jonggrang up there)" } as CheckInput["conn"],
    host: null,
    hostLoading: false,
    hostUnsupported: false,
    latencyMs: null,
    projects: null,
    chosen: null,
    logins: [],
    skipped: [],
  };
  const steps = checklist(base);
  expect(steps[0].state).toBe("ok");
  expect(steps[1].state).toBe("error");
  expect(steps[1].line).toContain("could not start: candi is not running in session main");
  expect(steps[1].line).toContain("run jonggrang up there");
  expect(steps[1].fix).toBe("jonggrang attach --remote me@box");
  const old = checklist({ ...base, conn: { ...base.conn, reason: "[startup] version: jonggrang 0.40 is too old" } as CheckInput["conn"] });
  expect(old[1].line).toContain("Update jonggrang there");
  expect(old[1].fix).toContain("install.sh");
});
