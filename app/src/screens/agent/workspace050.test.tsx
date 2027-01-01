// The agent workspace on 0.50 store data (workspace050.entry.tsx, MockBackend.v50()):
// approval buttons from the host's answer keys, the context meter from
// context_tokens / context_budget, Stop through agent_interrupt. The 0.49 host
// (../panes/workspace.entry.tsx, MockBackend.v4()) keeps the context_used meter.
import { expect, open, test } from "nsh/test";
import { answerRowKey, answerRowOrder, reasonText, waitTick, type AnswerButton } from "./ApprovalCard";

const ENTRY = "./workspace050.entry.tsx";
const OLD = "../panes/workspace.entry.tsx";
const DESK = { width: 1440, height: 900, platform: "linux" as const };
type App = Awaited<ReturnType<typeof open>>;
const calls = (app: App) => app.texts("id:calls").join("\n");
const text = (app: App, sel: string) => app.texts(sel).join("");

test("0.50 host: approval buttons come from the answer keys; answering types the key", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-card");
  // answer_keys ["1", "2", "3"]: a button per key, labels from the screen's box (3 is "No (esc)": Deny).
  await app.waitFor("id:approval-1");
  expect(app.shows("id:approval-2")).toBe(true);
  expect(app.shows("id:approval-deny")).toBe(true);
  expect(text(app, "id:approval-1")).toContain("Allow once");
  await app.press("id:approval-1");
  await app.waitUntil(() => /paneKeys\["[^"]+",\["1"\]\]/.test(calls(app)));
});

test("0.50 host: context meter from context_tokens / context_budget; Stop interrupts through agent_interrupt", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-3");
  await app.waitFor("id:composer-context-label");
  await app.waitUntil(() => text(app, "id:composer-context-label") === "84k / 200k");
  await app.waitFor("id:composer-stop");
  await app.press("id:composer-stop");
  await app.waitUntil(() => calls(app).includes('agentInterrupt["worker-3"'));
  expect(calls(app)).not.toContain('["Escape"]');
});

test("Stop: the button reads 'Stopping…' until the pane shows the interrupt, then goes (the host still says working)", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-3");
  await app.press("id:w3-spinner");
  await app.waitFor("id:composer-stop");
  await app.press("id:composer-stop");
  await app.waitUntil(() => calls(app).includes('agentInterrupt["worker-3"'));
  await app.waitUntil(() => text(app, "id:composer-stop-label") === "Stopping…");
  // Disabled while stopping (a press is refused): one interrupt only.
  expect(calls(app).split("\n").filter((l) => l.startsWith("agentInterrupt")).length).toBe(1);
  await app.press("id:w3-interrupted");
  await app.waitUntil(() => !app.shows("id:composer-stop"));
});

test("BB-01: Esc on the agent page stops a busy agent, from the composer too; once while Stopping…", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-3");
  await app.waitFor("id:composer-stop");
  await app.type("id:composer-input", "next");
  await app.keyboard.press("escape");
  await app.waitUntil(() => calls(app).includes('agentInterrupt["worker-3"'));
  await app.waitUntil(() => text(app, "id:composer-stop-label") === "Stopping…");
  await app.keyboard.press("escape");
  await app.wait(100);
  expect(calls(app).split("\n").filter((l) => l.startsWith("agentInterrupt")).length).toBe(1);
});

test("BB-01: Esc with the composer focused (a message typed) still stops the busy agent", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-3");
  await app.waitFor("id:composer-stop");
  await app.type("id:composer-input", "next");
  await app.keyboard.press("escape");
  await app.waitUntil(() => calls(app).includes('agentInterrupt["worker-3"'));
});

test("approval card: one press answers once; the row keeps Allow once at its right edge", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-1");
  await app.press("id:approval-1");
  await app.waitUntil(() => /paneKeys\["[^"]+",\["1"\]\]/.test(calls(app)));
  await app.wait(150);
  expect(calls(app).split("\n").filter((l) => l.startsWith("paneKeys")).length).toBe(1);
  const b = (key: string, role: AnswerButton["role"]): AnswerButton => ({ key, label: key, hint: key, role });
  expect(answerRowOrder([b("Escape", "deny"), b("1", "once"), b("2", "other")]).map((x) => x.key)).toEqual(["2", "1"]);
  expect(answerRowKey(b("1", "once"))).toBe(answerRowKey({ ...b("1", "once"), label: "Allow once" }));
});

test("0.50 host: an agent without context tokens keeps the context_used meter", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-lead");
  await app.waitFor("id:composer-context-label");
  await app.waitUntil(() => text(app, "id:composer-context-label") === "30%");
});

test("0.49 host: the meter falls back to context_used", async () => {
  const app = await open(OLD, DESK);
  await app.waitFor("id:composer-context-label");
  expect(text(app, "id:composer-context-label")).toBe("30%");
});

test("recipient menu in the workspace: rows take the mouse (hover, click)", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:composer-recipient");
  await app.press("id:composer-recipient");
  await app.waitFor("id:recipient-menu");
  await app.hover("id:recipient-menu-lead");
  await app.press("id:recipient-menu-lead");
  await app.waitUntil(() => !app.shows("id:recipient-menu"));
  expect(text(app, "id:composer-recipient-name")).toBe("lead");
});

test("plain question: no card, a hint above the composer, 'Reply to …'; Enter answers at once (answer: true), never queued", async () => {
  const app = await open(ENTRY, DESK);
  await app.press("id:pick-worker-2");
  await app.waitFor("id:question-hint");
  expect(app.shows("id:approval-card")).toBe(false);
  expect(app.shows("id:plan-card")).toBe(false);
  expect(text(app, "id:question-hint-text")).toBe("worker-2 is waiting for your reply");
  // No choices listed in the question: no quick-reply chips.
  expect(app.shows("id:question-hint-chips")).toBe(false);
  await app.type("id:composer-input", "mock it");
  await app.press("id:composer-send");
  await app.waitUntil(() => /agentPrompt\["worker-2","mock it",[^\n]*"answer":true/.test(calls(app)));
  expect(app.shows("id:queued-chip")).toBe(false);
  // Optimistic: the hint clears at once.
  await app.waitUntil(() => !app.shows("id:question-hint"));
});

test("permission box: the card stays and no hint; a working agent still queues a message", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-card");
  expect(app.shows("id:question-hint")).toBe(false);
  await app.press("id:pick-worker-3");
  await app.waitFor("id:composer-stop");
  expect(app.shows("id:question-hint")).toBe(false);
  expect(app.shows("id:approval-card")).toBe(false);
  await app.type("id:composer-input", "then add tests");
  await app.press("id:composer-send");
  await app.waitUntil(() => calls(app).includes('agentPrompt["worker-3","then add tests"'));
  expect(calls(app)).not.toMatch(/agentPrompt\["worker-3","then add tests",[^\n]*"answer":true/);
});

test("BB-03: the card's digit keys answer with nothing focused; the composer keeps its digits", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:approval-1");
  await app.keyboard.press("1");
  await app.waitUntil(() => /paneKeys\["[^"]+",\["1"\]\]/.test(calls(app)));
  // Typing a digit in the composer types it: no second answer.
  await app.type("id:composer-input", "2");
  await app.wait(100);
  expect(app.value("id:composer-input")).toBe("2");
  expect(calls(app)).not.toMatch(/paneKeys\["[^"]+",\["2"\]\]/);
});

test("BB-04: a narrow panel (a shell split at 1280) hides the rail and the header's secondary text", async () => {
  const app = await open(ENTRY, DESK);
  await app.waitFor("id:workspace-header");
  await app.waitFor("id:workspace-rail");
  await app.setViewport(560, 900);
  await app.waitUntil(() => !app.shows("id:workspace-rail"));
  // Name and status chip stay, side by side (no overlap).
  const name = app.layout("id:workspace-name")!;
  const pill = app.layout("id:workspace-status")!;
  expect(name.width).toBeGreaterThan(20);
  expect(pill.x).toBeGreaterThanOrEqual(name.x + name.width - 1);
  // The composer footer stays inside the box.
  const box = app.layout("id:composer-footer")!;
  const send = app.layout("id:composer-send")!;
  expect(send.x + send.width).toBeLessThanOrEqual(box.x + box.width + 1);
});

test("BB-22 / BB-23 units: reason lines; the waiting clock ticks every second for a minute", () => {
  expect(reasonText("Make count.sh executable and run the gate check Quoted text in this command can't be checked before it runs", "~/app")).toBe(
    "Make count.sh executable and run the gate check\nQuoted text in this command can't be checked before it runs\ncwd ~/app",
  );
  expect(reasonText("Run the tests", "~/app")).toBe("Run the tests · cwd ~/app");
  expect(reasonText(null, null)).toBe("");
  expect(waitTick(1000, 30_000)).toBe(1000);
  expect(waitTick(1000, 90_000)).toBe(15000);
  expect(waitTick(null, 90_000)).toBe(15000);
});
