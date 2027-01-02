// send-scroll-jump: every message sent from the composer made the Conversation jump to the top for
// a frame (then back down). Each test sends several messages and samples, on every frame until the
// sent text shows, where the Conversation's last item is: while the user was at the bottom it must
// stay at the bottom on every frame (no frame at a different offset). Scrolled up to read, the view
// stays where it was and a "new messages ↓" chip shows instead.
import { expect, open, test } from "nsh/test";
import type { TranscriptItem } from "../../store";
import { leftEnd, rowKey, shownItems } from "./model";

const ENTRY = "./leadpage.entry.tsx";
const DESK = { width: 1396, height: 819, platform: "macos" as const };
type App = Awaited<ReturnType<typeof open>>;

async function openLead(app: App, ...hooks: string[]) {
  for (const h of hooks) await app.press(`id:${h}`);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-lead");
  await app.press("id:side-agent-lead");
  await app.waitFor("id:agent-panel");
  await app.waitFor("id:composer-input");
  await app.waitFor("text:note-059");
  await app.wait(200);
}

/** How far the content's end is below the viewport's bottom (0: at the end; > 0: scrolled up). */
function gap(app: App): number {
  const conv = app.layout("id:conversation")!;
  const end = app.layout("id:conversation-end");
  if (!end) return Number.POSITIVE_INFINITY;
  return end.y - (conv.y + conv.height);
}

/** Sends `text` and samples `gap` every frame until `until` shows (and a few frames after). */
async function sendAndSample(app: App, text: string, until: string, after?: () => Promise<void>): Promise<number[]> {
  const samples: number[] = [];
  const look = () => samples.push(gap(app));
  await app.type("id:composer-input", text);
  look();
  await app.press("id:composer-send");
  look();
  if (after) await after();
  await app.waitUntil(() => {
    look();
    return app.shows(`text:${until}`);
  });
  let n = 0;
  await app.waitUntil(() => (look(), ++n > 20), { timeout: 2000 }).catch(() => undefined);
  await app.wait(150);
  look();
  return samples;
}

/** Every sample within a few points of the end: no frame elsewhere. */
function neverLeftTheEnd(samples: number[]) {
  const worst = Math.max(...samples.map((g) => Math.abs(g)));
  expect(worst).toBeLessThanOrEqual(30);
}

test("idle agent: five sends, the Conversation stays at the bottom on every frame", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many");
  expect(Math.abs(gap(app))).toBeLessThanOrEqual(30);
  for (let i = 1; i <= 5; i++) {
    const samples = await sendAndSample(app, `idle send ${i}`, `idle send ${i}`);
    neverLeftTheEnd(samples);
  }
});

test("a long reply after a send: still at the bottom on every frame", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many");
  for (let i = 1; i <= 3; i++) {
    const samples = await sendAndSample(app, `ask ${i}`, `ask ${i}`);
    neverLeftTheEnd(samples);
    const more: number[] = [];
    await app.press("id:hook-reply");
    await app.waitUntil(() => (more.push(gap(app)), app.texts().some((t) => t.startsWith("reply-"))));
    await app.wait(200);
    more.push(gap(app));
    neverLeftTheEnd(more);
  }
});

test("busy agent with a queue: sends queue, then deliver, and the Conversation never jumps", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many", "hook-busy");
  for (let i = 1; i <= 3; i++) {
    const samples: number[] = [];
    await app.type("id:composer-input", `queued send ${i}`);
    await app.press("id:composer-send");
    // The chip shows the first queued message (and a count): sample the frames after each send.
    let n = 0;
    await app.waitUntil(() => (samples.push(gap(app)), ++n > 30 && app.texts().some((t) => t.includes("queued send 1"))), { timeout: 3000 });
    await app.wait(200);
    samples.push(gap(app));
    neverLeftTheEnd(samples);
  }
  for (let i = 1; i <= 3; i++) {
    const samples: number[] = [];
    await app.press("id:hook-deliver");
    await app.waitUntil(() => (samples.push(gap(app)), app.shows(`text:queued send ${i}`)));
    await app.wait(250);
    samples.push(gap(app));
    neverLeftTheEnd(samples);
  }
});

test("agent with a pending card: the card and the send keep the Conversation at the bottom", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many");
  const samples: number[] = [];
  await app.press("id:hook-pending");
  await app.waitUntil(() => (samples.push(gap(app)), app.shows("id:approval-card")));
  await app.wait(200);
  samples.push(gap(app));
  neverLeftTheEnd(samples);
  await app.press("id:hook-idle");
  await app.waitUntil(() => !app.shows("id:approval-card"));
  await app.wait(200);
  for (let i = 1; i <= 3; i++) neverLeftTheEnd(await sendAndSample(app, `after card ${i}`, `after card ${i}`));
});

test("scrolled up to read: a send keeps the view where it was and shows 'new messages ↓'", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many");
  await app.scroll("id:conversation", -600);
  await app.wait(200);
  const before = app.layout("text:note-030")!.y;
  expect(app.shows("id:conversation-new")).toBe(false);
  await app.press("id:hook-more");
  await app.waitFor("text:note-060");
  await app.wait(200);
  expect(app.layout("text:note-030")!.y).toBeCloseTo(before, 0);
  await app.waitFor("id:conversation-new");
  // The chip takes the user to the end, and it goes away.
  await app.press("id:conversation-new");
  await app.wait(250);
  expect(Math.abs(gap(app))).toBeLessThanOrEqual(30);
  await app.waitUntil(() => !app.shows("id:conversation-new"));
});

test("row keys: a rebuilt item with the same content keeps its key; changed content gets a new one", () => {
  const a: TranscriptItem = { type: "assistant", text: "hello" };
  const b: TranscriptItem = { type: "assistant", text: "hello" };
  const [sa] = shownItems([a], "normal");
  const [sb] = shownItems([b], "normal");
  expect(sa).not.toBe(sb);
  expect(rowKey(sa, 0)).toBe(rowKey(sb, 0));
  const [sc] = shownItems([{ type: "assistant", text: "hello!" }], "normal");
  expect(rowKey(sc, 0)).not.toBe(rowKey(sa, 0));
  const t: TranscriptItem = { type: "tool", name: "Bash", target: "ls", output: [], ok: null };
  const done: TranscriptItem = { ...t, output: ["a"], ok: true };
  expect(rowKey(shownItems([t], "normal")[0], 0)).not.toBe(rowKey(shownItems([done], "normal")[0], 0));
});

test("leaving the end: only the user's scroll up, never content that grows or is clamped", () => {
  expect(leftEnd({ y: 500, h: 1000 }, { y: 300, h: 1000 })).toBe(true);
  expect(leftEnd({ y: 500, h: 1000 }, { y: 500, h: 1400 })).toBe(false);
  expect(leftEnd({ y: 500, h: 1000 }, { y: 0, h: 300 })).toBe(false);
});
