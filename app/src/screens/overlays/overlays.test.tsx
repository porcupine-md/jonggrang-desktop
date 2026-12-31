// Overlays over the mock store: palette, sessions switcher, shortcuts sheet, context menus.
import { expect, open, test } from "nsh/test";

const ENTRY = "./overlays.entry.tsx";
const desktop = { width: 1200, height: 900, platform: "linux" as const };

async function connected(opts: object = desktop) {
  const app = await open(ENTRY, opts);
  await app.waitUntil(() => app.texts("id:agents").join("").includes("worker-1"));
  return app;
}

const log = (app: { texts(s: string): string[] }) => app.texts("id:log").join("\n");

test("palette lists agents, shells, tasks, files, projects, machines and commands", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  const t = app.texts("id:goto").join(" ");
  for (const s of ["worker-1", "zsh", "login-form", "src/login/**", "app", "devbox", "Board", "Search Memory…"]) expect(t).toContain(s);
  await app.press("id:goto >> text:worker-2");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain("open agent:devbox:app:worker-2 pin");
});

test("palette: '>' lists commands with their shortcuts", async () => {
  const app = await connected();
  await app.press("id:btn-commands");
  await app.waitFor("id:goto");
  const t = app.texts("id:goto").join(" ");
  for (const s of ["Toggle Inspector", "Toggle Sidebar", "Keyboard Shortcuts", "Switch Session or Project…", "Inbox"]) expect(t).toContain(s);
  expect(t).not.toContain("worker-1");
  // Menu commands carry their shortcut, formatted for Linux.
  expect(t).toContain("Ctrl+Shift+B");
  expect(t).toContain("Ctrl+Alt+I");
});

test("palette: recent first, prefix scopes, split toggle, commands run", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.press("id:goto >> text:worker-1");
  await app.press("id:btn-palette");
  expect(app.texts("id:goto").join(" ")).toContain("Recent");
  await app.press("id:goto-split");
  await app.press("id:goto >> text:worker-2");
  expect(log(app)).toContain("open agent:devbox:app:worker-2 split");

  // Go to Agent… pre-fills "@": only agents and shells.
  await app.press("id:btn-agent");
  const t = app.texts("id:goto").join(" ");
  expect(t).toContain("worker-1");
  expect(t).not.toContain("login-form");
  expect(t).not.toContain("Toggle Inspector");
  await app.press("id:goto >> text:zsh");
  expect(log(app)).toContain("open agent:devbox::zsh pin");

  // Commands: shell extras and menu items run their handlers.
  await app.press("id:btn-commands");
  await app.press("id:goto >> text:Toggle Inspector");
  expect(log(app)).toContain("cmd inspector");
  await app.press("id:btn-commands");
  await app.press("id:goto >> text:Machines › devbox");
  expect(log(app)).toContain("menu machine devbox");

  // A task opens the board.
  await app.press("id:btn-palette");
  await app.press("id:goto >> text:login-form Login form");
  expect(log(app)).toContain("open view:board:app pin");

  // Keyboard Shortcuts from the palette.
  await app.press("id:btn-commands");
  await app.press("id:goto >> text:Keyboard Shortcuts");
  await app.waitFor("id:shortcuts-list");
});

test("shortcuts sheet: generated from the menu, grouped and searchable", async () => {
  const app = await connected();
  await app.press("id:btn-shortcuts");
  await app.waitFor("id:shortcuts-list");
  expect(app.shows("id:shortcuts-group-view")).toBe(true);
  expect(app.shows("id:shortcuts-group-go")).toBe(true);
  expect(app.shows("id:shortcuts-group-help")).toBe(true);
  // Roles with no label/shortcut leave Edit out.
  expect(app.shows("id:shortcuts-group-edit")).toBe(false);
  expect(app.texts("id:shortcut-toggle-sidebar").join(" ")).toContain("Ctrl+Shift+B");
  expect(app.texts("id:shortcut-go-to-anything").join(" ")).toContain("Ctrl+K");
  await app.type("id:shortcuts-search", "split");
  expect(app.shows("id:shortcut-split-right")).toBe(true);
  expect(app.shows("id:shortcut-toggle-sidebar")).toBe(false);
  await app.clear("id:shortcuts-search");
  await app.type("id:shortcuts-search", "zzz");
  expect(app.shows("id:shortcuts-empty")).toBe(true);
});

test("sessions switcher: projects by session, then machines", async () => {
  const app = await connected();
  await app.press("id:btn-sessions");
  await app.waitFor("id:sessions");
  await app.waitUntil(() => app.texts("id:sessions").join(" ").toUpperCase().includes("SESSION MAIN"));
  const t = app.texts("id:sessions").join(" ");
  expect(t).toContain("app");
  expect(t).toContain("devbox");
  await app.press("id:sessions >> text:app");
  expect(log(app)).toContain("open view:board:app pin");
});

test("agent context menu: open, split, inspect, actions", async () => {
  const app = await connected();
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Show in Inspector");
  await app.press("text:Show in Inspector");
  expect(log(app)).toContain("inspect agent:devbox:app:worker-1");
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Open as Split");
  await app.press("text:Open as Split");
  expect(log(app)).toContain("open agent:devbox:app:worker-1 split");
  await app.rightClick("id:row-worker-1");
  await app.waitFor("text:Open in New Tab");
  const labels = app.texts().join(" ");
  for (const s of ["Open in New Tab", "Send Esc", "Restart", "Stop…", "Open Task login-form", "Copy Pane ID"]) expect(labels).toContain(s);
  await app.press("text:Open Task login-form");
  expect(log(app)).toContain("open view:board:app pin");
});

test("phone: palette is full screen and lists the same result sections as on desktop", async () => {
  const app = await connected({ width: 390, height: 844 });
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  expect(app.shows("id:goto-split")).toBe(false);
  expect(app.layout("id:overlay-palette")?.width).toBe(390);
  // The results are on screen (the list was 0 high at phone width).
  await app.waitFor("id:goto >> text:worker-2");
  const t = app.texts("id:goto").join(" ");
  for (const s of ["Agents", "Shells", "Tasks", "login-form"]) expect(t).toContain(s);
  expect(app.layout("id:goto >> text:worker-2")!.height).toBeGreaterThan(0);
});

test("desktop palette: near the top, Open as split inside the panel footer", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  const panel = app.layout("id:goto")!;
  expect(panel.y).toBeGreaterThan(60);
  expect(panel.y).toBeLessThan(100);
  const split = app.layout("id:goto-split")!;
  const footer = app.layout("id:goto-footer")!;
  // Inside the panel's footer row, at its right end.
  expect(split.y).toBeGreaterThanOrEqual(footer.y);
  expect(split.y + split.height).toBeLessThanOrEqual(footer.y + footer.height);
  expect(split.y + split.height).toBeLessThanOrEqual(panel.y + panel.height);
  expect(split.x + split.width).toBeLessThanOrEqual(panel.x + panel.width);
  expect(split.x).toBeGreaterThan(panel.x + panel.width / 2);
});

test("v3 palette: marks are drawn from entry data, never unicode glyphs; shortcuts are keycaps", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  const t = app.texts("id:goto").join(" ");
  for (const g of ["●", "▸", "▹", "⌂", "▤", "◐", "✔", "✖", "⊟"]) expect(t).not.toContain(g);
  // Section labels are sentence case; the panel is the v3 rounded surface.
  expect(t).toContain("Agents");
  expect(t).not.toContain("AGENTS");
  expect(app.viewStyle("id:goto")?.cornerRadii).toEqual([12, 12, 12, 12]);
  expect(app.texts("id:goto-split").join(" ")).toContain("Open as split");
  await app.press("id:goto-split");
  expect(app.texts("id:goto-split").join(" ")).toContain("Split: on");
  const cmds = await connected();
  await cmds.press("id:btn-commands");
  await cmds.waitFor("id:goto");
  // The shortcut is its own text (a keycap), apart from the label.
  expect(cmds.texts()).toContain("Ctrl+Shift+B");
});

test("v3 sessions switcher: same panel, no glyphs", async () => {
  const app = await connected();
  await app.press("id:btn-sessions");
  await app.waitFor("id:sessions");
  expect(app.viewStyle("id:sessions")?.cornerRadii).toEqual([12, 12, 12, 12]);
  const t = app.texts("id:sessions").join(" ");
  for (const g of ["●", "▸", "▹", "⌂", "＋", "✎", "✖"]) expect(t).not.toContain(g);
});

test("phone palette: a task's status pill sits at the right of its row, not over the id", async () => {
  const app = await connected({ width: 390, height: 844 });
  await app.press("id:btn-palette");
  await app.waitFor("id:goto >> text:api-auth Auth API");
  const label = app.layout("id:goto >> text:api-auth Auth API")!;
  const pill = app.layout("id:goto >> text:Needs you")!;
  // Same row, right of the label (it used to overflow the 20pt mark column to the left edge).
  expect(Math.abs(pill.y + pill.height / 2 - (label.y + label.height / 2))).toBeLessThan(6);
  expect(pill.x).toBeGreaterThanOrEqual(label.x + label.width);
});

test("palette opens with the first row highlighted: Return opens it", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  // The topmost agent row (needs you first, then the team's order).
  const y = (n: string) => app.layout(`id:goto >> text:${n}`)!.y;
  const first = ["lead", "worker-1", "worker-2"].sort((a, b) => y(a) - y(b))[0];
  await new Promise((r) => setTimeout(r, 50));
  await app.keyboard.press("enter");
  await app.waitFor("id:goto", { state: "gone" });
  expect(log(app)).toContain(`open agent:devbox:app:${first} pin`);
});

test("palette closes when the window crosses the phone / desktop breakpoint", async () => {
  const app = await connected();
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  await app.setViewport(390, 844);
  await app.waitFor("id:goto", { state: "gone" });
  // Reopened at phone width, it is the full-screen form.
  await app.press("id:btn-palette");
  await app.waitFor("id:goto");
  expect(app.layout("id:overlay-palette")?.width).toBe(390);
});
