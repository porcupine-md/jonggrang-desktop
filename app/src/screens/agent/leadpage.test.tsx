// The lead's agent page × harness (leadpage.entry.tsx: the whole shell over MockBackend.v53()).
// User report: a pi lead's page read "Nothing in this agent's scrollback yet." and jumped on
// every open. The lead page must look like a worker page for every harness: Conversation
// (the host transcript when the harness has one, else the pane's output), Terminal, composer,
// rail; the empty state only for a pane with no output (the composer still there); the
// Conversation scrolls to the end once, then follows only while the user is at the end.
import { expect, open, test } from "nsh/test";

const ENTRY = "./leadpage.entry.tsx";
const W = 1396;
const H = 819;
const DESK = { width: W, height: H, platform: "macos" as const };
type App = Awaited<ReturnType<typeof open>>;

async function openLead(app: App, ...hooks: string[]) {
  for (const h of hooks) await app.press(`id:${h}`);
  await app.press("id:hook-connect");
  await app.waitFor("id:side-agent-lead");
  await app.press("id:side-agent-lead");
  await app.waitFor("id:agent-panel");
}

/** The page of a worker: header tabs, composer and rail, all inside the window. */
async function looksLikeAWorkerPage(app: App) {
  await app.waitFor("id:composer-input");
  for (const id of ["tab-conversation", "tab-terminal", "composer-input", "agent-rail", "workspace-status"]) {
    const l = app.layout(`id:${id}`);
    expect(l).not.toBeNull();
    expect(l!.x + l!.width).toBeLessThanOrEqual(W + 0.5);
    expect(l!.y + l!.height).toBeLessThanOrEqual(H + 0.5);
  }
  const p = app.layout("id:agent-panel")!;
  expect(p.x + p.width).toBeLessThanOrEqual(W + 0.5);
  expect(p.y + p.height).toBeLessThanOrEqual(H + 0.5);
}

test("claude lead: the host transcript, tabs, composer and rail", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-claude");
  await looksLikeAWorkerPage(app);
  await app.waitFor("text:I'll split it into two tasks.");
  expect(app.shows("id:conversation-empty")).toBe(false);
  expect(app.shows("id:live-terminal-notice")).toBe(false);
});

for (const h of ["pi", "codex", "opencode", "gemini"]) {
  test(`${h} lead (no host transcript): the pane's output, tabs, composer and rail`, async () => {
    const app = await open(ENTRY, DESK);
    await openLead(app, `hook-${h}`);
    await looksLikeAWorkerPage(app);
    await app.waitUntil(() => app.shows("id:conversation") && !app.shows("id:conversation-empty"));
    await app.press("id:tab-terminal");
    await app.waitFor("id:workspace-terminal");
    expect(app.shows("id:composer-input")).toBe(true);
    await app.press("id:tab-conversation");
    await app.waitFor("id:conversation");
  });
}

test("pi lead whose host transcript has no events yet: the pane's output, not 'nothing in the scrollback'", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-pi-empty-tx");
  await looksLikeAWorkerPage(app);
  await app.waitUntil(() => !app.shows("id:conversation-empty"));
});

test("a lead that has just started (empty pane): the empty state, and the composer is still there", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-pi", "hook-pane-empty");
  await looksLikeAWorkerPage(app);
  await app.waitFor("id:conversation-empty");
  expect(app.texts("id:conversation-empty").join("")).toContain("Nothing in this agent's scrollback yet.");
});

test("a lead with no pane here: the Conversation says why; tabs and rail stay", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-pi", "hook-no-pane");
  await app.waitFor("id:conversation-empty");
  await app.waitUntil(() => app.texts("id:conversation-empty").join("").includes("has no pane here"));
  expect(app.shows("id:tab-conversation")).toBe(true);
  expect(app.shows("id:tab-terminal")).toBe(true);
  expect(app.shows("id:agent-rail")).toBe(true);
});

test("a long draft for the lead: the composer stays a few lines tall and the page stays in the window", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-pi", "hook-long-draft");
  await looksLikeAWorkerPage(app);
  expect(app.layout("id:composer-input")!.height).toBeLessThanOrEqual(200.5);
  expect(app.shows("id:composer-send")).toBe(true);
  const send = app.layout("id:composer-send")!;
  expect(send.y + send.height).toBeLessThanOrEqual(H + 0.5);
});

test("the Conversation scrolls to the end once, then follows new items only while at the end", async () => {
  const app = await open(ENTRY, DESK);
  await openLead(app, "hook-many");
  await app.waitFor("text:note-059");
  await app.wait(150);
  const conv = app.layout("id:conversation")!;
  const visible = (t: string) => {
    const l = app.layout(`text:${t}`);
    return !!l && l.y >= conv.y - 0.5 && l.y + l.height <= conv.y + conv.height + 0.5;
  };
  expect(visible("note-059")).toBe(true);
  // Scrolled up to read: a new item does not pull the view down.
  await app.scroll("id:conversation", -600);
  await app.wait(150);
  const before = app.layout("text:note-030")!.y;
  expect(visible("note-059")).toBe(false);
  await app.press("id:hook-more");
  await app.waitFor("text:note-060");
  await app.wait(200);
  expect(app.layout("text:note-030")!.y).toBeCloseTo(before, 0);
  expect(visible("note-060")).toBe(false);
  // Back at the end: it follows again.
  await app.scroll("id:conversation", 100000);
  await app.wait(150);
  await app.press("id:hook-more");
  await app.waitFor("text:note-061");
  await app.wait(200);
  expect(visible("note-061")).toBe(true);
});
