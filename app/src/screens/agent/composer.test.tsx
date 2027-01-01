// v5 composer (design/v5-GAPS.md §1.5, §11) over MockBackend.v4():
// recipient chip and menu, `@agent` switch, sending elsewhere with the
// "Sent to" toast, model and autonomy pickers, meter, Stop, round send, the
// Board's ⌘L dock to the lead, and the pure helpers.
import { expect, open, test } from "nsh/test";
import type { AgentView } from "../../store";
import { draftKey, draftOf, pickedUp, resetDrafts, setDraft } from "../../store";
import { autonomyOf, composerMeter, sentNoteText } from "./Composer";
import { filterRecipients, holdWording, isNotReadyError, leadingAgent, notReadyReason, recipientDetail, recipientsOf, sendOrHold } from "./Recipient";
import { keymap } from "../../shell/menu";

const ENTRY = "./composer.entry.tsx";
const DESK = { width: 1440, height: 900, platform: "linux" as const };
type App = Awaited<ReturnType<typeof open>>;
const calls = (app: App) => app.texts("id:calls").join("\n");
const text = (app: App, sel: string) => app.texts(sel).join("");

test("helpers: meter, autonomy, @agent, recipients", () => {
  expect(composerMeter(null, 124000, 200000)).toEqual({ fill: 0.62, label: "124k / 200k", tip: null });
  // No budget: derived from tokens / used.
  expect(composerMeter(0.5, 100000, null)!.label).toBe("100k / 200k");
  expect(composerMeter(null, 252000, 200000)).toMatchObject({ fill: 1, label: "252k / 200k" });
  expect(composerMeter(null, 90000, null)!.label).toBe("90k");
  expect(composerMeter(0.53, null, null)!.label).toBe("53%");
  expect(composerMeter(null, null, null)).toBe(null);

  expect(autonomyOf("x\n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n")).toBe("bypass");
  expect(autonomyOf("x\n  ⏵⏵ accept edits on (shift+tab to cycle)\n")).toBe("edits");
  expect(autonomyOf("x\n  ⏸ plan mode on (shift+tab to cycle)\n")).toBe("plan");
  expect(autonomyOf("x\n  ? for shortcuts\n")).toBe("ask");
  expect(autonomyOf("● Waiting for tasks.\n")).toBe(null);

  const names = ["lead", "worker-1"];
  expect(leadingAgent("@lead please plan", names)).toEqual({ name: "lead", rest: "please plan" });
  expect(leadingAgent("@Worker-1 hi", names)).toEqual({ name: "worker-1", rest: "hi" });
  expect(leadingAgent("@lea", names)).toBe(null);
  expect(leadingAgent("@src/api.ts fix it", names)).toBe(null);
  expect(leadingAgent("ask @lead", names)).toBe(null);

  const v = (name: string, role: string, task: string | null, pane: string | null = `p-${name}`): AgentView =>
    ({ id: name, name, role, harness: "claude", pane, task: task ? { id: task, title: task, status: "claimed" } : null, state: "idle", states: ["idle"], needsInput: null, confirm: null, unseen: false, lastOutputAt: null, activity: null }) as AgentView;
  const opts = recipientsOf([v("worker-1", "worker", "login"), v("lead", "lead", "plan"), v("reviewer", "reviewer", null)], { leadFirst: true });
  expect(opts.map((o) => o.name)).toEqual(["lead", "worker-1", "reviewer"]);
  expect(recipientDetail(opts[0])).toBe("lead · plan");
  expect(recipientDetail(opts[1])).toBe("login");
  expect(filterRecipients(opts, "rev").map((o) => o.name)).toEqual(["reviewer"]);
  expect(filterRecipients(opts, "login").map((o) => o.name)).toEqual(["worker-1"]);
  // BB-25: the sidebar's order and numbers; a pane-less agent is left out, keeping the others' numbers.
  const numbered = recipientsOf([v("worker-2", "worker", null), v("reviewer", "reviewer", null, null), v("worker-1", "worker", null), v("lead", "lead", null)]);
  expect(numbered.map((o) => `${o.name}:${o.number}`)).toEqual(["lead:1", "worker-1:2", "worker-2:3"]);

  // ⌘L is in the sheet for the Board too; worker-3's drawer row is there.
  const ids = keymap().map((k) => k.id);
  expect(ids).toContain("message-lead");
  expect(ids.indexOf("open-drawer")).toBe(ids.indexOf("close-drawer") - 2);
});

test("recipient: the chip names the view's agent; the menu retargets; a send elsewhere toasts with View", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer >> id:composer-recipient");
  expect(text(app, "id:composer >> id:composer-recipient-name")).toBe("worker-3");
  expect(app.shows("text:Message worker-3…")).toBe(true);

  await app.press("id:composer >> id:composer-recipient");
  await app.waitFor("id:composer >> id:recipient-menu");
  expect(app.shows("id:composer >> id:recipient-menu-lead")).toBe(true);
  expect(app.shows("id:composer >> id:recipient-menu-reviewer")).toBe(true);
  await app.type("id:composer >> id:recipient-menu-filter", "rev");
  await app.waitUntil(() => !app.shows("id:composer >> id:recipient-menu-lead"));
  await app.clear("id:composer >> id:recipient-menu-filter");
  await app.waitFor("id:composer >> id:recipient-menu-lead");
  await app.press("id:composer >> id:recipient-menu-lead");
  await app.waitUntil(() => !app.shows("id:composer >> id:recipient-menu"));
  expect(text(app, "id:composer >> id:composer-recipient-name")).toBe("lead");
  expect(app.shows("text:Message lead…")).toBe(true);

  await app.type("id:composer >> id:composer-input", "plan the search task");
  await app.press("id:composer >> id:composer-send");
  await app.waitFor("id:composer >> id:composer-sent");
  expect(text(app, "id:composer >> id:composer-sent-text")).toBe("Sent to lead");
  expect(calls(app)).toContain('agentPrompt["lead","plan the search task"');
  // The view's own send path was not used.
  expect(text(app, "id:self")).toBe("");
  await app.press("id:composer >> id:composer-sent-view");
  await app.waitUntil(() => text(app, "id:opened") === "lead");
});

test("recipient: `@agent ` at the start switches it; `@` lists agents before files", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer >> id:composer-recipient");
  await app.type("id:composer >> id:composer-input", "@worker-1 check the form");
  await app.waitUntil(() => text(app, "id:composer >> id:composer-recipient-name") === "worker-1");
  expect(app.value("id:composer >> id:composer-input")).toBe("check the form");

  await app.clear("id:composer >> id:composer-input");
  await app.press("id:composer >> id:composer-at");
  await app.waitFor("id:composer >> id:composer-pick-agent-lead");
  await app.waitFor("id:composer >> id:composer-pick-src/api/routes.ts");
  await app.press("id:composer >> id:composer-pick-agent-lead");
  await app.waitUntil(() => text(app, "id:composer >> id:composer-recipient-name") === "lead");
  expect(app.value("id:composer >> id:composer-input")).toBe("");

  // A file mention stays in the text (attach starts one too).
  await app.press("id:composer >> id:composer-attach");
  await app.waitFor("id:composer >> id:composer-pick-src/api/client.ts");
  await app.press("id:composer >> id:composer-pick-src/api/client.ts");
  await app.waitFor("id:composer >> id:composer-chips");
  expect(text(app, "id:composer >> id:composer-chips")).toContain("@src/api/client.ts");
  expect(text(app, "id:composer >> id:composer-recipient-name")).toBe("lead");
});

test("toolbar: model picker types /model, autonomy shift+tabs to the mode, Stop with icon, round send", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer >> id:composer-recipient");
  // The model: the agent's, with a menu of the harness's models.
  expect(text(app, "id:composer >> id:composer-model")).toContain("Sonnet");
  await app.press("id:composer >> id:composer-model");
  await app.press("id:composer-model-menu-opus");
  await app.waitUntil(() => text(app, "id:typed") === "/model opus");

  // Autonomy from the pane footer; choosing another mode presses shift+tab until it shows.
  await app.waitFor("id:composer >> id:composer-autonomy-label");
  expect(text(app, "id:composer >> id:composer-autonomy-label")).toBe("Bypass permissions");
  await app.press("id:composer >> id:composer-autonomy");
  await app.press("id:composer-autonomy-menu-ask");
  await app.waitUntil(() => calls(app).includes('paneKeys["w1:p4",["shift+tab"]]'));
  await app.waitUntil(() => text(app, "id:composer >> id:composer-autonomy-label") === "Ask before commands");
  expect(app.shows("id:composer >> id:composer-error")).toBe(false);

  // worker-3 is busy: Stop shows (square icon), and the send button says Queue.
  await app.waitFor("id:composer >> id:composer-stop");
  expect(app.shows("label:Stop worker-3")).toBe(true);
  expect(app.enabled("id:composer >> id:composer-send")).toBe(false);
  await app.type("id:composer >> id:composer-input", "next");
  expect(app.enabled("id:composer >> id:composer-send")).toBe(true);
  expect(app.shows("label:Queue ⏎")).toBe(true);
  const send = app.layout("id:composer >> id:composer-send")!;
  expect(Math.round(send.width)).toBe(28);
  expect(Math.round(send.height)).toBe(28);
  await app.press("id:composer >> id:composer-send");
  await app.waitUntil(() => text(app, "id:self") === "next");
});

test("model: the chip follows /model: the pick at once, then the transcript's answer; the menu ticks it", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer >> id:composer-model");
  // The launch model (AgentSummary.model "sonnet"), by its name.
  expect(text(app, "id:composer >> id:composer-model-label")).toBe("Sonnet");
  await app.press("id:composer >> id:composer-model");
  await app.press("id:composer-model-menu-opus");
  await app.waitUntil(() => text(app, "id:typed") === "/model opus");
  // Claude Code answered "Set model to Opus 5.5": the chip says so, and stays past the confirm window.
  await app.waitUntil(() => text(app, "id:composer >> id:composer-model-label") === "Opus 5.5");
  await new Promise((r) => setTimeout(r, 600));
  expect(text(app, "id:composer >> id:composer-model-label")).toBe("Opus 5.5");
  expect(app.shows("id:composer >> id:composer-error")).toBe(false);
  await app.press("id:composer >> id:composer-model");
  await app.waitFor("id:composer-model-menu-opus");
  expect(text(app, "id:composer-model-menu-opus")).toBe("✓ opus");
  expect(text(app, "id:composer-model-menu-haiku")).toBe("haiku");
  await app.press("id:composer-model-menu-opus");

  // No answer: the pick shows, then reverts with an error after the window.
  await app.press("no-confirm");
  await app.press("id:composer >> id:composer-model");
  await app.press("id:composer-model-menu-haiku");
  await app.waitUntil(() => text(app, "id:composer >> id:composer-model-label") === "Haiku");
  await app.waitFor("id:composer >> id:composer-error");
  expect(text(app, "id:composer >> id:composer-error")).toContain("did not confirm the switch to haiku");
  expect(text(app, "id:composer >> id:composer-model-label")).toBe("Opus 5.5");

  // Autonomy follows what the agent reports (its footer), with no click in the app.
  await app.waitUntil(() => text(app, "id:composer >> id:composer-autonomy-label") === "Bypass permissions");
  await app.press("footer-plan");
  await app.waitUntil(() => text(app, "id:composer >> id:composer-autonomy-label") === "Plan mode");
});

test("meter and the bare composer: '124k / 200k', no store means a fixed chip", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:bare");
  expect(text(app, "id:bare >> id:composer-context-label")).toBe("124k / 200k");
  expect(text(app, "id:bare >> id:composer-model")).toBe("gpt-5");
  expect(app.enabled("id:bare >> id:composer-recipient")).toBe(false);
  expect(app.shows("id:bare >> id:composer-autonomy")).toBe(false);
  expect(text(app, "id:composer >> id:composer-context-label")).toBe("30%");
});

test("Board dock: 'to lead', sends to the lead, ⌘L focuses the input", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:board-dock");
  expect(text(app, "id:board-dock >> id:composer-recipient-name")).toBe("lead");
  expect(app.shows("id:board-dock >> text:to")).toBe(true);
  await app.type("id:board-dock >> id:composer-input", "add a search task");
  await app.press("id:board-dock >> id:composer-send");
  await app.waitUntil(() => calls(app).includes('agentPrompt["lead","add a search task"'));
  // Its own agent: no toast.
  expect(app.shows("id:board-dock >> id:composer-sent")).toBe(false);
  // The lead first in its menu.
  await app.press("id:board-dock >> id:composer-recipient");
  await app.waitFor("id:board-dock >> id:recipient-menu");
  const menu = text(app, "id:board-dock >> id:recipient-menu");
  expect(menu.indexOf("lead")).toBeLessThan(menu.indexOf("worker-1"));
  expect(menu.indexOf("lead")).toBeGreaterThanOrEqual(0);
  await app.press("hook-focus");
  expect(app.shows("id:composer-input")).toBe(true);
});

test("workspace: the agent workspace's composer has the recipient menu (store wired)", async () => {
  const app = await open("../panes/workspace.entry.tsx", DESK);
  await app.waitFor("id:composer-recipient");
  expect(text(app, "id:composer-recipient-name")).toBe("worker-1");
  expect(app.enabled("id:composer-recipient")).toBe(true);
  await app.press("id:composer-recipient");
  await app.waitFor("id:recipient-menu-lead");
});

// ------------------------------------------------------------------ v6 F1 / F11

const TRUST = { kind: "question" as const, title: "Trust this folder?", question: "", options: [{ key: "1", label: "Yes, proceed" }], raw_box: "" };

test("v6 helpers: not-ready reasons, hold wording, note lines, pickup, drafts", async () => {
  const v = (extra: object) => ({ name: "lead", needsInput: null, confirm: null, busy: false, ...extra }) as Parameters<typeof notReadyReason>[0];
  expect(notReadyReason(v({ needsInput: TRUST }))).toBe("trust prompt open");
  expect(notReadyReason(v({ needsInput: { ...TRUST, kind: "permission", title: "Bash" } }))).toBe("permission prompt open");
  expect(notReadyReason(v({ needsInput: { ...TRUST, title: "Question", options: [] } }))).toBe(null); // a plain question takes the reply
  expect(notReadyReason(v({ hostState: "blocked" }))).toBe("blocked");
  expect(notReadyReason(v({}))).toBe(null);
  expect(isNotReadyError(new Error("agent in w1:p1 is not ready (blocked); nothing was sent"))).toBe(true);
  expect(isNotReadyError(new Error("not connected"))).toBe(false);
  expect(holdWording("lead", "trust prompt open")).toBe("sends when lead is ready (trust prompt open)");
  expect(sentNoteText({ agent: "lead", how: "held", reason: "trust prompt open" })).toBe("Queued · sends when lead is ready (trust prompt open)");
  expect(sentNoteText({ agent: "worker-1", how: "delivered" })).toBe("Delivered to worker-1 · runs after the current turn");
  expect(sentNoteText({ agent: "lead", how: "sent" })).toBe("Sent to lead");

  expect(pickedUp("Plan the  search\ntask", ["something else", "plan the search task"])).toBe(true);
  expect(pickedUp("Plan the search task", ["hello"])).toBe(false);

  // sendOrHold: a trust dialog holds without a call; a "not ready" refusal holds; other errors reject.
  const held: string[] = [];
  let view: object = { name: "lead", needsInput: TRUST, confirm: null };
  const fake = { agentView: () => view as never, queuePrompt: (a: string, t: string) => held.push(`${a}:${t}`) };
  let called = 0;
  expect(await sendOrHold(fake, "lead", "goal", async () => (called++, "sent"))).toBe("held");
  expect(called).toBe(0);
  view = { name: "lead", needsInput: null, confirm: null };
  expect(await sendOrHold(fake, "lead", "again", async () => Promise.reject(new Error("lead is not ready (blocked)")))).toBe("held");
  expect(held).toEqual(["lead:goal", "lead:again"]);
  let thrown = "";
  await sendOrHold(fake, "lead", "x", async () => Promise.reject(new Error("boom"))).catch((e: Error) => (thrown = e.message));
  expect(thrown).toBe("boom");
  view = { name: "lead", needsInput: null, confirm: null, busy: true };
  expect(await sendOrHold(fake, "lead", "y", async () => "sent")).toBe("delivered");

  resetDrafts();
  const k = draftKey("composer", "app", "lead");
  setDraft(k, "half a thought");
  expect(draftOf(k)).toBe("half a thought");
  expect(draftOf(draftKey("composer", "app", "worker-1"))).toBe("");
  setDraft(k, "");
  expect(draftOf(k)).toBe("");
});

test("F1: the dock's draft survives closing and reopening it", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:board-dock >> id:composer-input");
  await app.type("id:board-dock >> id:composer-input", "half a plan");
  await app.press("toggle-dock");
  await app.waitUntil(() => !app.shows("id:board-dock"));
  await app.press("toggle-dock");
  await app.waitFor("id:board-dock >> id:composer-input");
  expect(app.value("id:board-dock >> id:composer-input")).toBe("half a plan");
});

test("F1: a send the host refuses as not ready is queued with the reason, kept, and sent later", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:board-dock >> id:composer-input");
  await app.press("lead-blocked");
  await app.type("id:board-dock >> id:composer-input", "build a wc clone");
  await app.press("id:board-dock >> id:composer-send");
  await app.waitFor("id:board-dock >> id:queued-chip");
  expect(text(app, "id:board-dock >> id:queued-text")).toContain("build a wc clone");
  await app.waitFor("id:board-dock >> id:queued-error");
  expect(text(app, "id:board-dock >> id:queued-when")).toContain("sends when lead is ready");
  // Never silent: the draft box is free again, the text is held in the chip, not lost.
  expect(app.value("id:board-dock >> id:composer-input")).toBe("");
  await app.press("id:board-dock >> id:queued-open");
  expect(text(app, "id:opened")).toContain("lead");
  await app.press("lead-ready");
  await app.press("id:board-dock >> id:queued-send");
  await app.waitUntil(() => !app.shows("id:board-dock >> id:queued-chip"));
  expect(calls(app)).toContain('agentPrompt["lead","build a wc clone"');
});

test("F1: any other send error shows inline under the box and keeps the draft", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:board-dock >> id:composer-input");
  await app.press("lead-broken");
  await app.type("id:board-dock >> id:composer-input", "plan it");
  await app.press("id:board-dock >> id:composer-send");
  await app.waitFor("id:board-dock >> id:composer-error");
  expect(text(app, "id:board-dock >> id:composer-error")).toContain("connection lost");
  expect(app.value("id:board-dock >> id:composer-input")).toBe("plan it");
  expect(app.shows("id:board-dock >> id:queued-chip")).toBe(false);
});

test("F11: a send to a busy agent says Delivered · runs after the current turn; the chip stays until dismissed", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer >> id:composer-input");
  await app.waitUntil(() => app.shows("id:composer >> id:composer-stop"));
  await app.type("id:composer >> id:composer-input", "also add a flag");
  await app.press("id:composer >> id:composer-send");
  await app.waitFor("id:composer >> id:composer-sent");
  expect(text(app, "id:composer >> id:composer-sent-text")).toBe("Delivered to worker-3 · runs after the current turn");

  await app.press("deliver-lead");
  await app.waitFor("id:board-dock >> id:delivered-chip");
  expect(text(app, "id:board-dock >> id:delivered-when")).toBe("runs after the current turn");
  expect(text(app, "id:board-dock >> id:delivered-text")).toContain("ship the search task");
  await app.press("id:board-dock >> id:delivered-dismiss");
  await app.waitUntil(() => !app.shows("id:board-dock >> id:delivered-chip"));
});
