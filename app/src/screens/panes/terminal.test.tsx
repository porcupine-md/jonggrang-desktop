// The Terminal as a real terminal: the key mapping table, focus mode (enter, type,
// bindings over the app's shortcuts, leave), the poll-rate switch on a host without
// the pane stream, and a plain shell pane opening in focus mode.
import { expect, open, test } from "nsh/test";
import { ESC_ESC_MS } from "./controller";
import { focusBindings, LEAVE_FOCUS_KEY, parseTerminalData, PASTE_END, PASTE_START, paneSession, pasteText, refusalHelp, REFUSAL_NOBODY, typingRefusal } from "./model";
import { FOCUS_POLL_MS, POLL_MS } from "./stream";

type App = Awaited<ReturnType<typeof open>>;
const calls = async (app: App) => {
  await app.press("id:ctl-calls");
  const log = app.texts("id:shell-log").join("\n").split("\n");
  return log[log.length - 1] ?? "";
};

test("key mapping: every special key a terminal sends becomes its pane_keys name", () => {
  const table: [string, string][] = [
    ["\r", "enter"],
    ["\x7f", "backspace"],
    ["\t", "tab"],
    ["\x1b[Z", "shift+tab"],
    ["\x1b", "esc"],
    ["\x1b[A", "up"],
    ["\x1b[B", "down"],
    ["\x1b[C", "right"],
    ["\x1b[D", "left"],
    ["\x1bOA", "up"],
    ["\x1b[H", "home"],
    ["\x1b[F", "end"],
    ["\x1bOH", "home"],
    ["\x1b[1~", "home"],
    ["\x1b[4~", "end"],
    ["\x1b[5~", "pageup"],
    ["\x1b[6~", "pagedown"],
    ["\x1b[2~", "insert"],
    ["\x1b[3~", "delete"],
    ["\x1bOP", "f1"],
    ["\x1b[15~", "f5"],
    ["\x1b[24~", "f12"],
    ["\x01", "ctrl+a"],
    ["\x03", "ctrl+c"],
    ["\x04", "ctrl+d"],
    ["\x1a", "ctrl+z"],
    ["\x00", "ctrl+space"],
    ["\x1c", "ctrl+\\"],
    ["\x1bx", "alt+x"],
    ["\x1bB", "alt+B"],
    ["\x1b.", "alt+."],
    ["\x1b\r", "alt+enter"],
    ["\x1b\x7f", "alt+backspace"],
    ["\x1b\x03", "ctrl+alt+c"],
    ["\x1b[1;5A", "ctrl+up"],
    ["\x1b[1;5D", "ctrl+left"],
    ["\x1b[1;2C", "shift+right"],
    ["\x1b[1;3B", "alt+down"],
    ["\x1b[1;5H", "ctrl+home"],
    ["\x1b[3;5~", "ctrl+delete"],
    ["\x1b[5;2~", "shift+pageup"],
  ];
  for (const [raw, key] of table) expect([raw, parseTerminalData(raw)]).toEqual([raw, [{ key }]]);
  // Esc Esc stays two keys (the controller reads it as "leave focus mode").
  expect(parseTerminalData("\x1b\x1b")).toEqual([{ key: "esc" }, { key: "esc" }]);
  // Text around keys, and a bracketed paste as text.
  expect(parseTerminalData("ls -la\r")).toEqual([{ text: "ls -la" }, { key: "enter" }]);
  // A multi-line bracketed paste stays bracketed (line ends as Return); one line goes plain.
  expect(parseTerminalData("\x1b[200~echo 1\necho 2\x1b[201~")).toEqual([{ text: "\x1b[200~echo 1\recho 2\x1b[201~" }]);
  expect(parseTerminalData("\x1b[200~pwd\x1b[201~")).toEqual([{ text: "pwd" }]);
  // The emulator's answers to queries (device attributes, cursor position, OSC colours, focus) are dropped.
  expect(parseTerminalData("\x1b[?1;2cq\x1b[12;40R\x1b]11;rgb:0000/0000/0000\x07\x1b[I")).toEqual([{ text: "q" }]);
  // A key the host cannot name goes as its raw sequence.
  expect(parseTerminalData("\x1b[1;5A", (k) => k !== "ctrl+up")).toEqual([{ text: "\x1b[1;5A" }]);
});

test("focus bindings: ctrl+letters (Ctrl+C too), tab, esc, alt+letters except on macOS", () => {
  const linux = new Map(focusBindings(false));
  expect(linux.get("ctrl+c")).toBe("ctrl+c");
  expect(linux.get("ctrl+k")).toBe("ctrl+k");
  expect(linux.get("alt+b")).toBe("alt+b");
  expect(linux.get("shift+tab")).toBe("shift+tab");
  expect(linux.get("escape")).toBe("esc");
  expect(linux.size).toBe(3 + 26 * 2);
  const mac = new Map(focusBindings(true));
  expect(mac.get("alt+b")).toBe(undefined);
  expect(mac.get("ctrl+c")).toBe("ctrl+c");
  expect(LEAVE_FOCUS_KEY).toBe("ctrl+shift+escape");
});

test("a shell pane opens as the framed terminal in focus mode; typing goes to the pane", async () => {
  const app = await open("./terminal.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:shell-view");
  // No agent header or composer: the frame bar says where keys go and how to leave.
  expect(app.shows("id:workspace-header")).toBe(false);
  expect(app.shows("id:composer-input")).toBe(false);
  await app.waitFor("id:frame-typing");
  expect(app.texts("id:frame-typing").join("")).toBe("Typing into zsh");
  expect(app.texts("id:frame-leave").join("")).toMatch(/Ctrl\+Shift\+Esc(ape)? or Esc Esc to leave/);
  expect(app.texts("id:frame-type").join("")).toContain("Stop typing");
  // 1:1 while focused: the grid is not soft-wrapped.
  expect(app.texts("id:pane-softwrap").join("")).toBe("0");

  await app.press("id:ctl-clear");
  // Text is batched into pane_send without Enter; Enter is a key of its own, in order.
  await app.type("id:pane-terminal", "ls");
  await app.keyboard.press("enter");
  await app.keyboard.press("ctrl+c");
  await app.keyboard.press("up");
  await app.wait(100);
  expect(await calls(app)).toBe('paneSend(["w2:p1","ls",false])|paneKeys(["w2:p1",["enter"]])|paneKeys(["w2:p1",["ctrl+c"]])|paneKeys(["w2:p1",["up"]])');

  // The app's own shortcuts give way: Ctrl+K goes to the pane.
  await app.press("id:ctl-clear");
  await app.keyboard.press("ctrl+k");
  await app.wait(50);
  expect(await calls(app)).toBe('paneKeys(["w2:p1",["ctrl+k"]])');

  // Ctrl+Shift+Esc leaves: the bindings go, the bar shows the pane again.
  await app.keyboard.press(LEAVE_FOCUS_KEY);
  await app.waitUntil(() => !app.shows("id:frame-typing"));
  expect(app.texts("id:frame-type").join("")).toContain("Type in terminal");
  await app.press("id:ctl-clear");
  await app.keyboard.press("ctrl+k");
  await app.wait(50);
  expect(await calls(app)).toBe("");

  // Clicking the terminal enters focus mode again; Esc Esc leaves (one Esc reaches the pane).
  await app.press("id:pane-frame");
  await app.waitFor("id:frame-typing");
  await app.press("id:ctl-clear");
  await app.keyboard.press("escape");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:frame-typing"));
  expect(await calls(app)).toBe('paneKeys(["w2:p1",["esc"]])');
  expect(ESC_ESC_MS).toBeGreaterThan(100);

  // Typing into the terminal enters it too (on GTK the native terminal takes the click).
  await app.press("id:ctl-clear");
  await app.type("id:pane-terminal", "x");
  await app.waitFor("id:frame-typing");
  await app.wait(100);
  expect(await calls(app)).toBe('paneSend(["w2:p1","x",false])');
  // The toggle in the bar leaves and enters it.
  await app.press("id:frame-type");
  await app.waitUntil(() => !app.shows("id:frame-typing"));
  await app.press("id:frame-type");
  await app.waitFor("id:frame-typing");

  // Paste (Ctrl+Shift+V on Linux): a multi-line clipboard goes bracketed, so the shell
  // takes it as one block; one line goes as it is.
  await app.press("id:ctl-clip");
  await app.waitUntil(() => app.texts("id:shell-log").join("").includes("clip"));
  await app.press("id:ctl-clear");
  await app.keyboard.press("ctrl+shift+v");
  await app.wait(100);
  expect(await calls(app)).toBe(`paneSend(${JSON.stringify(["w2:p1", "\x1b[200~echo 1\recho 2\x1b[201~", false])})`);
  await app.press("id:ctl-clip1");
  await app.wait(50);
  await app.press("id:ctl-clear");
  await app.keyboard.press("ctrl+shift+v");
  await app.wait(100);
  expect(await calls(app)).toBe('paneSend(["w2:p1","pwd",false])');
});

test("a host that wants a candi confirm for shell typing: focus mode stops once, the frame says why", async () => {
  const app = await open("./terminal.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:frame-typing");
  await app.press("id:ctl-deny");
  await app.press("id:pane-frame");
  await app.waitFor("id:frame-typing");
  await app.press("id:ctl-clear");
  await app.type("id:pane-terminal", "ls");
  await app.keyboard.press("enter");
  await app.keyboard.press("up");
  await app.waitUntil(() => !app.shows("id:frame-typing"));
  await app.waitFor("id:frame-refused");
  // The mock pane id is bare (no session): the frame says where to attach without one.
  expect(app.texts("id:frame-refused-text").join("")).toContain("no candi is attached there");
  expect(app.texts("id:frame-refused-text").join("")).toContain("`jonggrang attach` in the project's folder");
  // The keys queued behind the refused call are dropped: at most the first call went out.
  await app.wait(100);
  expect((await calls(app)).split("|").filter(Boolean).length).toBe(1);
  // The banner alone says it: no error toast with the host's raw text on top (real-host check).
  expect(app.texts("id:last-error").join("")).toBe("no error");
  // Entering focus mode again clears it; dismiss clears it too.
  await app.press("id:frame-type");
  await app.waitFor("id:frame-typing");
  expect(app.shows("id:frame-refused")).toBe(false);
  await app.keyboard.press("ctrl+c");
  await app.waitFor("id:frame-refused");
  expect(app.texts("id:last-error").join("")).toBe("no error");
  await app.press("id:frame-refused-close");
  await app.waitUntil(() => !app.shows("id:frame-refused"));
});

test("typingRefusal: the host's confirm refusals, with or without the code", () => {
  expect(typingRefusal(new Error("[confirm_nobody] pane_send denied: nobody attached to confirm (…)"))).toBe(REFUSAL_NOBODY);
  expect(typingRefusal(new Error("pane_keys denied: nobody attached to confirm (no candi client …)"))).toBe(REFUSAL_NOBODY);
  expect(typingRefusal(new Error("pane_send denied by the user in candi"))).toContain("denied");
  expect(typingRefusal(new Error("[confirm_timeout] pane_send denied: timed out after 120s waiting for the user's confirm in candi"))).toContain("in time");
  expect(typingRefusal(new Error("[not_found] pane_send: no pane w9:p9"))).toBe(null);
});

test("refusalHelp: names the pane's session to attach to; other refusals pass through", () => {
  expect(paneSession("jgterm-w4/w1:p7")).toBe("jgterm-w4");
  expect(paneSession("w1:p7")).toBe(null);
  expect(refusalHelp(REFUSAL_NOBODY, "jgterm-w4/w1:p7")).toContain("`jonggrang attach --session jgterm-w4`");
  expect(refusalHelp(REFUSAL_NOBODY, "jgterm-w4/w1:p7")).toContain("press a (allow this kind)");
  expect(refusalHelp(REFUSAL_NOBODY, null)).toContain("`jonggrang attach` in the project's folder");
  const denied = "Typing into this shell was denied on the host (candi confirm).";
  expect(refusalHelp(denied, "s/w1:p7")).toBe(denied);
});

test("pasteText: multi-line pastes are bracketed with Return line ends", () => {
  expect(pasteText("ls")).toBe("ls");
  expect(pasteText("a\r\nb\nc\n")).toBe(`${PASTE_START}a\rb\rc\r${PASTE_END}`);
  expect(PASTE_START).toBe("\x1b[200~");
  expect(PASTE_END).toBe("\x1b[201~");
});

test("poll rate: fast screen reads while focused on a host without the stream, back off when not", async () => {
  const app = await open("./terminalpoll.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:frame-typing");
  await app.waitUntil(() => app.texts("id:frame-poll").join("") === `poll ${FOCUS_POLL_MS}`);
  await app.press("id:ctl-clear");
  await app.wait(FOCUS_POLL_MS * 4);
  const fast = (await calls(app)).split("|").filter((c) => c.startsWith('paneReadAnsi(["w2:p1",{"screen":true}])'));
  expect(fast.length).toBeGreaterThan(1);

  await app.press("id:frame-type");
  await app.waitUntil(() => !app.shows("id:frame-typing"));
  await app.press("id:ctl-clear");
  await app.wait(FOCUS_POLL_MS * 4);
  expect((await calls(app)).includes("paneReadAnsi")).toBe(false);
  expect(POLL_MS).toBeGreaterThan(FOCUS_POLL_MS);
});

test("stream host: focus mode keeps the stream (no screen polling)", async () => {
  const app = await open("./terminal.entry.tsx", { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:frame-typing");
  await app.waitUntil(() => app.texts("id:frame-poll").join("") === "stream 0");
  await app.press("id:ctl-clear");
  await app.wait(FOCUS_POLL_MS * 3);
  expect((await calls(app)).includes("paneReadAnsi")).toBe(false);
});
