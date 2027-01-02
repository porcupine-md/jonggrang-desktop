// Machines screens over the mock store (machines.entry.tsx).
import { expect, open, test } from "nsh/test";
import { createStore, realHostBackend } from "../../store";
import { TwoSessionHost } from "../../store/realHost";
import { installDoneText, installErrorText } from "./model";
import { friendlyPairError, NOT_A_LINK_HINT } from "./Pairing";
import { type AgentLine, activityLine, agentLines, ago, isOpenProject, paneOfProject, projectGroups, projectMeta, shortActivity, sortLines } from "./rows";

const ENTRY = "./machines.entry.tsx";
const joined = (app: { texts(s?: string | null): string[] }, sel: string) => app.texts(sel).join(" ");

test("lists saved machines, connects and shows projects as inset cards of agents", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox");
  expect(joined(app, "id:machines-title")).toBe("Machines");
  expect(app.shows("id:machines-search")).toBe(true);
  expect(joined(app, "id:machine-devbox-meta")).toBe("full");
  expect(joined(app, "id:machine-devbox-tag")).toBe("Tunnel");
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

test("pairing link field: plain text shows a hint, a pairing link clears it", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:harness-mobile");
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  expect(app.shows("id:pair-link-hint")).toBe(false);
  await app.type("id:pair-link", "hello-not-a-link");
  await app.waitFor("id:pair-link-hint");
  expect(joined(app, "id:pair-link-hint")).toBe(NOT_A_LINK_HINT);
  expect(app.shows("id:pair-error")).toBe(false);
  await app.clear("id:pair-link");
  await app.waitUntil(() => !app.shows("id:pair-link-hint"));
  await app.type("id:pair-link", "jonggrang://pair?t=jgt1x&c=ABCD2345");
  await app.waitFor("id:pair-offer");
  expect(app.shows("id:pair-link-hint")).toBe(false);
});

test("pairing errors: SDK parse errors read as a damaged link, with the raw text as detail", () => {
  const raw = "invalid input: bad ticket encoding: non-zero trailing bits at 6";
  expect(friendlyPairError(raw)).toEqual({ text: "This pairing link is damaged or incomplete. Copy it again.", detail: raw });
  expect(friendlyPairError("invalid input: pairing URI without a version (v=1)").text).toContain("damaged or incomplete");
  expect(friendlyPairError("pairing URI version 3 is newer than this client understands (1): update it").text).toContain("newer jonggrang");
  // Anything else is shown as it is, with no duplicate detail line.
  expect(friendlyPairError("pairing refused: wrong code")).toEqual({ text: "pairing refused: wrong code", detail: null });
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

test("add over SSH: suggestion, connect, then an SSH machine whose page switches sessions", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  await app.press("id:add-method-ssh");
  await app.waitFor("id:ssh-setup");
  expect(joined(app, "id:ssh-note")).toContain("~/.ssh");
  expect(joined(app, "id:ssh-note")).toContain("jonggrang must be installed");
  await app.waitFor("id:ssh-suggestion-p1");
  await app.press("id:ssh-suggestion-p1");
  expect(app.value("id:ssh-target")).toBe("me@gpu.lan");
  expect(app.value("id:ssh-session")).toBe("main");
  await app.press("id:ssh-connect");
  await app.waitFor("id:machine-gpu-projects");
  expect(app.shows("id:add-machine")).toBe(false);
  expect(joined(app, "id:machine-gpu-tag")).toBe("SSH");
  expect(joined(app, "id:machine-gpu-meta")).toContain("me@gpu.lan");
  expect(joined(app, "id:machine-gpu-meta")).toContain("session main");
  // The machine page: the tag, the polling hint, and Switch to another session.
  await app.press("id:machine-gpu-more");
  await app.press("id:machine-gpu-open");
  await app.waitFor("id:machine-host-panes");
  expect(joined(app, "id:machine-page-tag")).toBe("SSH");
  expect(joined(app, "id:machine-host-panes")).toContain("polling");
  expect(joined(app, "id:machine-page-pairing-label")).toBe("Connection");
  await app.waitFor("id:session-new");
  await app.press("id:session-new");
  await app.type("id:session-dialog-field-name", "work");
  await app.press("id:session-dialog-confirm");
  await app.waitFor("id:session-work-switch");
  expect(app.shows("id:session-main-switch")).toBe(false);
  await app.press("id:session-work-switch");
  await app.waitUntil(() => joined(app, "id:machine-page-meta").includes("session work"));
  await app.waitFor("id:session-main-switch");
  // Rename from the page.
  await app.press("id:machine-page-rename");
  await app.clear("id:session-dialog-field-name");
  await app.type("id:session-dialog-field-name", "gpu2");
  await app.press("id:session-dialog-confirm");
  await app.waitFor("id:harness-current");
  await app.waitUntil(() => joined(app, "id:harness-current").includes("gpu2"));
});

test("SSH failures: friendly text per code, install instructions, saved machine shows the problem", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  await app.press("id:add-method-ssh");
  await app.type("id:ssh-target", "bad target");
  expect(app.shows("id:ssh-invalid")).toBe(true);
  await app.clear("id:ssh-target");
  await app.type("id:ssh-target", "me@bad");
  await app.press("id:ssh-connect");
  await app.waitFor("id:ssh-problem");
  expect(joined(app, "id:ssh-problem-title")).toBe("SSH login to me@bad was refused");
  expect(joined(app, "id:ssh-problem-hint")).toContain("ssh-agent");
  expect(joined(app, "id:ssh-problem-stderr")).toContain("Permission denied");
  expect(app.shows("id:ssh-problem-install")).toBe(false);
  await app.clear("id:ssh-target");
  await app.type("id:ssh-target", "me@nojg");
  await app.press("id:ssh-connect");
  await app.waitFor("id:ssh-problem-install");
  expect(joined(app, "id:ssh-problem-title")).toBe("jonggrang is not installed on me@nojg");
  expect(joined(app, "id:ssh-problem-install")).toContain("install.sh");
  // The saved row says the same.
  expect(joined(app, "id:machine-me-nojg-tag")).toBe("SSH");
  expect(joined(app, "id:machine-me-nojg-state")).toContain("jonggrang is not installed");
  expect(app.shows("id:machine-me-nojg-problem-install")).toBe(true);
});

test("jonggrang missing on an ssh host: Install jonggrang on <host> runs machine install and connects again", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  // No local jonggrang: nothing to install from, only the command to run there.
  await app.press("id:machines-pair");
  await app.press("id:add-method-ssh");
  await app.type("id:ssh-target", "me@noinst");
  await app.press("id:ssh-connect");
  await app.waitFor("id:ssh-problem-install");
  expect(app.shows("id:ssh-problem-install-run")).toBe(false);
  expect(joined(app, "id:ssh-problem-install")).toContain("install.sh");
  // A local jonggrang (0.53 core): the action appears; a failed install says why and keeps the command.
  await app.press("id:harness-local");
  await app.waitFor("id:ssh-problem-install-run");
  expect(joined(app, "id:ssh-problem-install-run")).toContain("Install jonggrang on me@noinst");
  expect(joined(app, "id:ssh-problem-install")).toContain("Or run this in a terminal there");
  await app.press("id:ssh-problem-install-run");
  await app.waitFor("id:ssh-problem-install-error");
  expect(joined(app, "id:ssh-problem-install-error")).toBe("The install failed: ssh me@noinst: connection reset by peer");
  expect(app.shows("id:ssh-problem-install-done")).toBe(false);
  // A good install: done text, then it connects again (the saved row goes online).
  await app.clear("id:ssh-target");
  await app.type("id:ssh-target", "me@nojg");
  await app.press("id:ssh-connect");
  await app.waitFor("id:ssh-problem-title");
  await app.waitFor("id:machine-me-nojg-problem-install-run");
  await app.press("id:machine-me-nojg-problem-install-run");
  await app.waitFor("id:machine-me-nojg-projects");
  expect(app.shows("id:machine-me-nojg-problem")).toBe(false);
});

test("install texts: installed, updated, up to date, and errors without their [code]", () => {
  const r = { target: "me@h", installed: true, version: "0.53.0", path: "~/.local/bin/jonggrang", was: null, source: "local", platform: "linux-x86_64" };
  expect(installDoneText(r, "me@h")).toBe("Installed jonggrang 0.53.0 on me@h. Connecting again…");
  expect(installDoneText({ ...r, was: "0.51.0" }, "me@h")).toBe("Updated me@h from 0.51.0 to jonggrang 0.53.0. Connecting again…");
  expect(installDoneText({ ...r, installed: false }, "me@h")).toBe("jonggrang 0.53.0 is already on me@h. Connecting again…");
  expect(installErrorText(new Error("refused by the host: [install_failed] ssh: timeout"))).toBe("The install failed: ssh: timeout");
  expect(installErrorText(new Error("[install_unsupported] no"))).toContain("update it to 0.53");
  expect(installErrorText(new Error("[jonggrang_missing] x"))).toContain("not installed on this computer");
});

test("This computer: listed first when a local jonggrang is found, saved on first connect; mobile builds hide SSH", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox");
  expect(app.shows("id:machine-this-computer")).toBe(false);
  await app.press("id:harness-local");
  await app.waitFor("id:machine-this-computer");
  const order = joined(app, "id:screen-machines");
  expect(order.indexOf("This computer")).toBeLessThan(order.indexOf("devbox"));
  expect(joined(app, "id:machine-this-computer-tag")).toBe("Local");
  // Unsaved: no rename / forget yet.
  await app.press("id:machine-this-computer-more");
  expect(app.shows("id:machine-this-computer-forget")).toBe(false);
  await app.press("id:machine-this-computer-connect");
  await app.waitFor("id:machine-this-computer-projects");
  await app.press("id:machine-this-computer-more");
  await app.waitFor("id:machine-this-computer-rename");
  // Rename a tunnel machine from its row.
  await app.press("id:machine-devbox-more");
  await app.press("id:machine-devbox-rename");
  await app.clear("id:machine-devbox-rename-dialog-field-name");
  await app.type("id:machine-devbox-rename-dialog-field-name", "devbox2");
  await app.press("id:machine-devbox-rename-dialog-confirm");
  await app.waitFor("id:machine-devbox2");
  // A mobile build: Pair and LAN only.
  await app.press("id:harness-mobile-build");
  await app.press("id:machines-pair");
  await app.waitFor("id:add-method-lan");
  expect(app.shows("id:add-method-ssh")).toBe(false);
  await app.press("id:add-method-lan");
  await app.waitFor("id:pair-addr");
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

test("real host: projects with agents first, the rest grouped; counts before a project is opened", async () => {
  const store = createStore(realHostBackend(), { teamDebounceMs: 10, paneTickMs: 50, eventTimeoutSec: 1, eventRetryMs: 20 });
  store.start();
  const end = Date.now() + 3000;
  while (!(store.machines().length > 0)) await new Promise((r) => setTimeout(r, 10));
  await store.connect("devbox");
  while (!(store.online() && Object.keys(store.projectTeams()).length > 0 && store.panes().length > 0)) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(store.lastError()).toBe(null);
  const g = projectGroups(store);
  expect(g.active.map((p) => p.name)).toEqual(["desktop", "core"]);
  expect(g.other.map((p) => p.name)).toEqual(["research", "pkgs", "lapis", "demo", "feat-test", "feat-test", "KOKO"]);
  // Agent rows come from the panes even though pane.project is a parent dir.
  expect(agentLines(store, "desktop").map((l) => l.name).sort()).toEqual(["lead", "worker-1", "worker-2"]);
  const desktop = store.projects().find((p) => p.name === "desktop")!;
  expect(projectMeta(store, desktop, agentLines(store, "desktop").length)).toBe("3 agents");
  store.stop();
});

test("agent rows match panes by project root and session, never by pane id or agent name", async () => {
  const mock = new TwoSessionHost();
  // A third project whose agent pane shares desktop's pane id and agent name, in desktop's session.
  const other = "/home/u/other/desktop";
  mock.data.projects.projects.push({ name: "desktop", path: other, running: true, status: "running", session: "main", workspace: "w9", last_used: 0 });
  mock.bySession.main.panes.push({ ...mock.bySession.main.panes[0], id: "w9:p1", workspace: "w9", project: other, agent: { name: "lead", role: "lead", status: "idle", project: other } });
  const store = createStore(mock, { teamDebounceMs: 10, paneTickMs: 20, eventTimeoutSec: 1, eventRetryMs: 20 });
  store.start();
  const wait = async (cond: () => boolean) => {
    const end = Date.now() + 3000;
    while (!cond()) {
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  await wait(() => store.machines().length > 0);
  await store.connect("devbox");
  await wait(() => store.online() && store.projects().length === 3 && store.panes().length === 2);
  const [desktop, lapis, twin] = store.projects();
  const w1 = store.panes().find((p) => p.id === "w1:p1")!;
  const w9 = store.panes().find((p) => p.id === "w9:p1")!;
  expect(paneOfProject(store, w1, desktop)).toBe(true);
  expect(paneOfProject(store, w9, desktop)).toBe(false);
  expect(paneOfProject(store, w9, twin)).toBe(true);
  // lapis runs in session ign: main's `w1:p1` lead is not its pane.
  expect(paneOfProject(store, w1, lapis)).toBe(false);
  expect(agentLines(store, lapis)).toEqual([]);
  expect(agentLines(store, twin).map((l) => l.pane?.id)).toEqual(["w9:p1"]);
  // Nothing open: no project is the open one; opening the twin by root marks only it.
  await store.setProject(other);
  expect(isOpenProject(store, twin)).toBe(true);
  expect(isOpenProject(store, desktop)).toBe(false);
  store.stop();
});
