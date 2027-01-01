// First run on 0.50 store data: agent logins from harness_status (installed, logged in or
// unknown), "jonggrang found" with host_info's path; a 0.49 host keeps the old checks (every
// sign-in unknown, the locally found path). Model cases live in ../machines/firstrun.test.tsx.
import { expect, open, test } from "nsh/test";
import type { HostInfo, Machine } from "../../store";
import { checklist, harnessLogins, type CheckInput } from "./model";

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
