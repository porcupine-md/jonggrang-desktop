// The agent workspace on 0.50 store data (workspace050.entry.tsx, MockBackend.v50()):
// approval buttons from the host's answer keys, the context meter from
// context_tokens / context_budget, Stop through agent_interrupt. The 0.49 host
// (../panes/workspace.entry.tsx, MockBackend.v4()) keeps the context_used meter.
import { expect, open, test } from "nsh/test";
import { answerRowKey, answerRowOrder, type AnswerButton } from "./ApprovalCard";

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
