// Shell chrome against a mock shaped like a real local jonggrang (store/realHost.ts): many
// projects over several sessions, tabs of several workspaces, agents in two projects, paths
// for `project`. Regression tests for research-v4 "Lead's own real-host test" bugs 1 and 4.
import { expect, test } from "nsh/test";
import { createStore, paneOfAgent, realHostBackend, type Machine } from "../store";
import { sortProjects, transportTag } from "./Sidebar";
import { projectAgents, projectHostTabs, shellPanes } from "./status";
import { clipToast, ERROR_TOAST_CHARS } from "./Toasts";

const FAST = { teamDebounceMs: 10, paneTickMs: 20, hiddenEvery: 4, eventTimeoutSec: 1, eventRetryMs: 20 };

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A real-host mock with candi tabs in several workspaces (core w1, research w2, desktop w5). */
async function connected() {
  const mock = realHostBackend();
  mock.data.tabs = [
    { id: "w1:t1", workspace: "w1", label: "team", focused: true, panes: 2 },
    { id: "w1:t9", workspace: "w1", label: "shells", focused: false, panes: 1 },
    { id: "w2:t1", workspace: "w2", label: "zsh", focused: true, panes: 1 },
    { id: "w5:t1", workspace: "w5", label: "team", focused: true, panes: 3 },
    { id: "w5:t9", workspace: "w5", label: "shells", focused: false, panes: 1 },
  ];
  const store = createStore(mock, FAST);
  store.start();
  await until(() => store.machines().length > 0);
  await store.connect("devbox");
  await until(() => store.online() && store.projects().length > 0 && store.panes().length > 0 && store.tabs().length > 0);
  return { mock, store };
}

test("real host: no project open → no host tab chips and no shells; opening one shows only its workspace's", async () => {
  const { store } = await connected();
  expect(store.currentProject()).toBe(null);
  expect(projectHostTabs(store)).toEqual([]);
  expect(shellPanes(store)).toEqual([]);

  await store.setProject("desktop");
  await until(() => store.board() !== null);
  expect(projectHostTabs(store).map((t) => t.id)).toEqual(["w5:t1", "w5:t9"]);
  // desktop's one shell (its cwd is the parent dir /home/u/KOKO), not core's or research's.
  expect(shellPanes(store).map((p) => p.id)).toEqual(["w5:p4"]);

  await store.setProject("core");
  await until(() => projectHostTabs(store).length > 0 && projectHostTabs(store)[0].workspace === "w1");
  expect(projectHostTabs(store).map((t) => t.id)).toEqual(["w1:t1", "w1:t9"]);
  expect(shellPanes(store).map((p) => p.id)).toEqual(["w1:p3"]);
  store.stop();
});

test("real host: a project running in another session has no host tabs here (workspace ids repeat)", async () => {
  const { store } = await connected();
  // lapis runs in session `ign` on its own w2; this connection's w2 is research's.
  await store.setProject("lapis");
  await new Promise((r) => setTimeout(r, 50));
  expect(projectHostTabs(store)).toEqual([]);
  store.stop();
});

test("real host: sidebar puts projects with agents first; idle ones go under More", async () => {
  const { store } = await connected();
  await until(() => Object.keys(store.projectTeams()).length > 0);
  expect(projectAgents(store, "desktop")).toBe(3);
  expect(projectAgents(store, "core")).toBe(2);
  const g = sortProjects(store.projects(), (p) => projectAgents(store, p.name), null);
  expect(g.active.map((p) => p.name)).toEqual(["desktop", "core"]);
  expect(g.idle.map((p) => p.name)).toEqual(["demo", "feat-test", "feat-test", "KOKO", "lapis", "pkgs", "research"]);
  // The open project stays in the top group even when idle.
  const open = sortProjects(store.projects(), (p) => projectAgents(store, p.name), "research");
  expect(open.active.map((p) => p.name)).toEqual(["research", "desktop", "core"]);
  store.stop();
});

test("machine rows: a small transport tag, no jargon", () => {
  const m = (over: Partial<Machine>) => ({ name: "x", id: "x", ticket: "", mode: "control", added: 0, transport: "iroh", store: "app", lite_fallback: [], ...over }) as Machine;
  expect(transportTag(m({ kind: "local", transport: "local" } as Partial<Machine>))).toBe("Local");
  expect(transportTag(m({ kind: "ssh" } as Partial<Machine>))).toBe("SSH");
  expect(transportTag(m({ transport: "lite" }))).toBe("LAN");
  expect(transportTag(m({ transport: "iroh" }))).toBe("Tunnel");
});

test("real host: a gone agent is not listed and never borrows another project's pane of the same name", async () => {
  // research's own reviewer-2 is live in another session; desktop's reviewer-2 left the team.
  const other = { id: "w2:p7", workspace: "w2", tab: "w2:t1", title: "reviewer-2 · claude", focused: false, kind: "agent", project: "/home/u/research", agent: { name: "reviewer-2", role: "reviewer", status: "working", project: "/home/u/research" } } as never;
  expect(paneOfAgent({ name: "reviewer-2", status: "gone" }, [other])).toBe(null);
  expect(paneOfAgent({ name: "reviewer-2", status: "idle" }, [other])).toBe(other);
  const { store } = await connected();
  await store.setProject("desktop");
  await until(() => store.board() !== null && store.agentViews().length === 4);
  expect(store.agentView("reviewer-2")!.state).toBe("done");
  // Sidebar, ⌘-number order and the palette list live agents only; board cards still find the harness.
  expect(store.liveAgentViews().map((v) => v.name)).toEqual(["lead", "worker-1", "worker-2"]);
  store.stop();
});

test("error toasts clip a long host error (serde's list of every method) to one short block", () => {
  const long = `Not found: candi pane.mark_seen: invalid_request: unknown variant \`pane.mark_seen\`, expected one of ${"`pane.read`, ".repeat(80)}`;
  const t = clipToast(long);
  expect(t.length).toBe(ERROR_TOAST_CHARS);
  expect(t.startsWith("Not found: candi pane.mark_seen")).toBe(true);
  expect(t.endsWith("…")).toBe(true);
  expect(clipToast("short")).toBe("short");
});
