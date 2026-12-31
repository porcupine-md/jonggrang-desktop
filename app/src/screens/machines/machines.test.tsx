// Machines screens over the mock store (machines.entry.tsx).
import { expect, open, test } from "nsh/test";
import { type AgentLine, activityLine, ago, shortActivity, sortLines } from "./rows";

const ENTRY = "./machines.entry.tsx";
const joined = (app: { texts(s?: string | null): string[] }, sel: string) => app.texts(sel).join(" ");

test("lists saved machines, connects and shows projects as inset cards of agents", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox");
  expect(joined(app, "id:machines-title")).toBe("Machines");
  expect(app.shows("id:machines-search")).toBe(true);
  expect(joined(app, "id:machine-devbox-meta")).toBe("full · iroh");
  // Unconnected: a muted card with the state and Connect.
  expect(joined(app, "id:machine-devbox-state")).toContain("not connected");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:project-app");
  expect(app.shows("id:machine-devbox-card")).toBe(false);
  expect(joined(app, "id:project-app-meta")).toContain("3 agents");
  // Agent rows: name + task, activity line, status.
  await app.waitFor("id:home-agent-app-worker-1");
  expect(joined(app, "id:home-agent-app-worker-1")).toContain("Login form");
  expect(app.shows("id:home-agent-app-worker-1-status-spinner")).toBe(true);
  // Sorted needs you → working → failed → done → idle: working worker-1 above idle lead and worker-2.
  const order = joined(app, "id:screen-machines");
  expect(order.indexOf("worker-1")).toBeLessThan(order.indexOf("lead"));
  expect(order.indexOf("lead")).toBeLessThan(order.indexOf("worker-2"));
  // No pane text yet (nothing watched): an idle agent says so.
  expect(joined(app, "id:home-agent-app-lead-activity")).toBe("Idle");
  // Collapse and expand the project.
  await app.press("id:project-app-toggle");
  expect(app.shows("id:home-agent-app-worker-1")).toBe(false);
  await app.press("id:project-app-toggle");
  expect(app.shows("id:home-agent-app-worker-1")).toBe(true);
  // A row opens the agent; the label opens the project page.
  await app.press("id:home-agent-app-worker-1");
  expect(joined(app, "id:harness-current")).toBe("agent:devbox:app:worker-1");
  await app.press("id:harness-home");
  await app.waitFor("id:project-app");
  await app.press("id:project-app");
  expect(joined(app, "id:harness-current")).toBe("project:devbox:app");
  await app.waitFor("id:project-agent-worker-1");
  expect(app.shows("id:screen-machine-page")).toBe(true);
  expect(app.shows("id:project-board")).toBe(true);
  expect(joined(app, "id:project-needs-you")).toContain("api-auth");
  // Sentence-case section labels with counts ("Needs you 1", "Agents 3"), not upper case.
  expect(joined(app, "id:project-needs-you-label")).toBe("Needs you");
  expect(joined(app, "id:project-needs-you-count")).toBe("1");
  expect(joined(app, "id:project-agents-label")).toBe("Agents");
  expect(joined(app, "id:project-agents-count")).toBe("3");
  expect(joined(app, "id:project-meta")).toContain("on devbox");
  // Approve is the 28pt v3 primary button, not a tall one.
  expect(app.layout("id:project-approve-api-auth")!.height).toBe(28);
  // The column uses the full content width (no 760 cap at 1200 wide).
  expect(app.layout("id:project-agents")!.width).toBeGreaterThan(1000);
  await app.press("id:project-agent-worker-1");
  expect(joined(app, "id:harness-current")).toBe("agent:devbox:app:worker-1");
});

test("mobile home: the search opens the palette, ⊕ adds an agent to the current project", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:harness-mobile");
  // One header line: the large title with the settings gear beside it, no "+" button.
  expect(joined(app, "id:machines-title")).toBe("Machines");
  await app.press("id:mobile-settings");
  expect(joined(app, "id:harness-settings")).toBe("1");
  const title = app.layout("id:machines-title");
  const gear = app.layout("id:mobile-settings");
  expect(Math.abs(title!.y + title!.height / 2 - (gear!.y + gear!.height / 2))).toBeLessThan(4);
  await app.press("id:machines-search");
  expect(joined(app, "id:harness-palette")).toBe("1");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:home-agent-app-worker-2");
  await app.press("id:project-app");
  // Phone project page: the meta line is not cut to "on…", and Approve is sized to the row (28, not 44).
  await app.waitFor("id:project-meta");
  expect(joined(app, "id:project-meta")).toContain("on devbox · 3 agents");
  expect(app.layout("id:project-meta")!.width).toBeGreaterThan(200);
  expect(app.layout("id:project-approve-api-auth")!.height).toBe(28);
  await app.press("id:harness-home");
  await app.waitFor("id:project-app-add");
  await app.press("id:project-app-add");
  await app.waitFor("id:project-app-dialog-confirm");
  await app.press("id:project-app-dialog-confirm");
  await app.waitUntil(() => joined(app, "id:project-app-meta").includes("4 agents"));
});

test("machine page: projects, sessions, disconnect", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox-connect");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:project-app");
  await app.press("id:machine-devbox-more");
  await app.press("id:machine-devbox-open");
  expect(joined(app, "id:harness-current")).toBe("machine:devbox");
  await app.waitFor("id:machine-page-sessions");
  expect(joined(app, "id:machine-page-projects")).toContain("app");
  await app.waitFor("id:machine-host-jonggrang");
  expect(joined(app, "id:machine-host-host")).toContain("devbox");
  expect(joined(app, "id:machine-host-jonggrang")).toContain("0.48.0");
  expect(joined(app, "id:machine-host-os")).toContain("linux x86_64");
  expect(joined(app, "id:machine-host-uptime")).toContain("3d 4h");
  expect(joined(app, "id:machine-host-grant")).toContain("full · session main");
  expect(app.shows("id:machine-page-old-host")).toBe(false);
  expect(joined(app, "id:machine-page-pairing")).toContain("mode full");
  await app.press("id:machine-page-disconnect");
  await app.waitFor("id:machine-page-connect");
  expect(joined(app, "id:machine-page-state")).toContain("not connected");
});

test("pairs by ticket and code, waiting for approval, then lists it", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  expect(app.shows("id:pairing")).toBe(true);
  await app.press("text:Ticket + code");
  await app.type("id:pair-ticket", "jgt1abcdef");
  await app.type("id:pair-code", "ABCD2345");
  await app.type("id:pair-name", "mbp");
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-step-waiting_for_approval");
  expect(app.shows("id:pair-stop")).toBe(true);
  await app.waitFor("id:machine-mbp");
  expect(app.shows("id:pairing")).toBe(false);
});

test("pairs from a jonggrang://pair link and shows a refusal", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:harness-mobile");
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  await app.type("id:pair-link", "jonggrang://pair?t=jgt1x&c=ABCD2345");
  await app.waitFor("id:pair-offer");
  expect(joined(app, "id:pair-offer")).toContain("devbox");
  await app.type("id:pair-name", "phone-host");
  await app.press("id:pair-submit");
  await app.waitFor("id:machine-phone-host");
  // A declined code shows the host's reason.
  await app.press("id:harness-deny-pair");
  await app.press("id:machines-pair");
  await app.press("text:Ticket + code");
  await app.type("id:pair-ticket", "jgt1zz");
  await app.type("id:pair-code", "BAD00000");
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-step-denied");
  expect(joined(app, "id:pair-progress")).toContain("Declined on the host");
  expect(joined(app, "id:pair-progress")).toContain("wrong or used code");
  expect(app.shows("id:pair-error")).toBe(false);
});

test("pairing progress: expired code, and Cancel while waiting", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  await app.press("id:harness-expire-pair");
  await app.press("id:machines-pair");
  await app.press("text:Ticket + code");
  await app.type("id:pair-ticket", "jgt1abcdef");
  await app.type("id:pair-code", "OLD00000");
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-step-expired");
  expect(joined(app, "id:pair-progress")).toContain("Code expired");
  // Try again and give up while the host has not answered.
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-step-waiting_for_approval");
  await app.press("id:pair-stop");
  await app.waitFor("id:pair-cancelled");
  expect(app.shows("id:pair-progress")).toBe(false);
  expect(app.shows("id:pair-error")).toBe(false);
  expect(app.shows("id:pairing")).toBe(true);
});

test("sessions: create, rename and kill (confirmed) on the machine page", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox-connect");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:project-app");
  await app.press("id:machine-devbox-more");
  await app.press("id:machine-devbox-open");
  await app.waitFor("id:session-new");
  await app.press("id:session-new");
  await app.waitFor("id:session-dialog");
  await app.type("id:session-dialog-field-name", "work");
  await app.press("id:session-dialog-confirm");
  await app.waitFor("id:session-work");
  expect(joined(app, "id:session-work")).toContain("running");
  // Rename work → ops.
  await app.press("id:session-work-rename");
  await app.waitFor("id:session-dialog-field-name");
  expect(app.value("id:session-dialog-field-name")).toBe("work");
  await app.clear("id:session-dialog-field-name");
  await app.type("id:session-dialog-field-name", "ops");
  await app.press("id:session-dialog-confirm");
  await app.waitFor("id:session-ops");
  expect(app.shows("id:session-work")).toBe(false);
  // Kill asks first; Cancel keeps it running.
  await app.press("id:session-ops-kill");
  await app.waitFor("id:session-dialog-title");
  expect(joined(app, "id:session-dialog-title")).toContain("Kill session ops?");
  await app.press("id:session-dialog-cancel");
  expect(joined(app, "id:session-ops")).toContain("running");
  await app.press("id:session-ops-kill");
  await app.waitFor("id:session-dialog-confirm");
  await app.press("id:session-dialog-confirm");
  await app.waitUntil(() => joined(app, "id:session-ops").includes("stopped"));
  expect(app.shows("id:session-ops-kill")).toBe(false);
});

test("an older host: update hint, no host info, no session actions", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:harness-old-host");
  await app.press("id:harness-old-host");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:project-app");
  await app.press("id:machine-devbox-more");
  await app.press("id:machine-devbox-open");
  await app.waitFor("id:machine-page-old-host");
  expect(joined(app, "id:machine-page-old-host")).toContain("host is on 0.47, update for live panes");
  await app.waitFor("id:machine-page-sessions");
  expect(app.shows("id:machine-page-host")).toBe(false);
  expect(app.shows("id:session-new")).toBe(false);
});

test("forget asks first, then removes the machine; no machines shows pairing", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox-more");
  await app.press("id:machine-devbox-more");
  await app.press("id:machine-devbox-forget");
  expect(app.shows("id:machine-devbox-confirm")).toBe(true);
  await app.press("id:machine-devbox-forget-no");
  expect(app.shows("id:machine-devbox-confirm")).toBe(false);
  await app.press("id:machine-devbox-forget");
  await app.press("id:machine-devbox-forget-yes");
  await app.waitFor("id:pairing");
  expect(app.shows("id:machine-devbox")).toBe(false);
});

test("agent rows end the activity line with the age (\" · 4m\")", () => {
  const now = Date.parse("2027-01-01T12:00:00Z");
  expect(ago(now - 4 * 60_000, now)).toBe("4m");
  expect(ago(now - 10_000, now)).toBe("now");
  expect(ago(now - 3 * 3600_000, now)).toBe("3h");
  const line = { name: "worker-1", harness: "claude", task: "Login form", activity: "Editing src/login/Form.tsx", status: "working" as const, age: "4m", pane: null };
  expect(activityLine(line)).toBe("Editing src/login/Form.tsx · 4m");
  expect(activityLine({ ...line, activity: "" })).toBe("4m");
});

test("agent rows show a short activity, not the raw terminal line (REPORT v3b 11)", () => {
  expect(shortActivity("Update(src/login/Form.tsx)")).toBe("Editing src/login/Form.tsx");
  expect(shortActivity("Bash(npx tsc --noEmit)")).toBe("Running npx tsc --noEmit");
  expect(shortActivity("Read(crates/gateway/src/lib.rs)")).toBe("Reading crates/gateway/src/lib.rs");
  expect(shortActivity("Allow Bash(rm -rf target/ node_modules/.cache)? (y/n)")).toBe("Allow rm -rf target/…?");
  expect(shortActivity("Done: api-auth passed its gate and is waiting for review.")).toBe("Done: api-auth passed its gate and is waiting…");
  expect(shortActivity("rate-limit is done. docs-auth still waits on login-form.")).toBe("rate-limit is done");
  expect(shortActivity("Context window exhausted")).toBe("Context window exhausted");
  expect(shortActivity("")).toBe("");
});

test("agent rows sort needs you, working, failed, done, idle; ties keep their order", () => {
  const l = (name: string, status: AgentLine["status"]): AgentLine => ({ name, harness: "", task: "", activity: "", status, age: "", pane: null });
  const rows = [l("lead", "idle"), l("w1", "working"), l("w3", "done"), l("w2", "needs-you"), l("w4", "failed"), l("w5", "working")];
  expect(sortLines(rows).map((r) => r.name)).toEqual(["w2", "w1", "w5", "w4", "w3", "lead"]);
});
