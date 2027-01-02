// The sidebar's Shells section over the mock store (shell.entry.tsx): New shell names shells
// "shell 1", "shell 2" with their terminal title (else folder) as the second line, and an open
// shell highlights its own row, not "Agents" (real-host check of the terminal).
import { expect, open, test } from "nsh/test";
import type { LayoutTreeNode } from "nsh/test";

const ENTRY = "./shell.entry.tsx";

/** The shell rows' testIDs on screen (`side-shell-<pane>`), in order. */
function shellRowIds(nodes: LayoutTreeNode[]): string[] {
  return nodes.flatMap((n) => [
    ...(n.testID && n.testID.startsWith("side-shell-") && !/-(name|title)$/.test(n.testID) ? [n.testID] : []),
    ...shellRowIds(n.children ?? []),
  ]);
}

test("Shells: new shells are named shell 1, shell 2 (folder beside); an open shell highlights its row, not Agents", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.press("id:hook-connect");
  await app.waitFor("id:side-new-shell");
  await app.press("id:side-new-shell");
  await app.waitUntil(() => app.texts("id:side-shells").join("").includes("(1)"));
  await app.press("id:side-new-shell");
  await app.waitUntil(() => app.texts("id:side-shells").join("").includes("(2)"));
  await app.press("id:side-shells");
  await app.waitFor("text:shell 2");
  expect(app.texts().filter((t) => /^shell [0-9]$/.test(t))).toEqual(["shell 1", "shell 2"]);
  // The mock's terminal title ("shell") says nothing new: the folder is the second line.
  expect(app.texts("id:side-agent-list").join(" ")).toContain("/home/me/code/app");
  // The second shell is open (New shell opens it): only its row is selected, no agent row.
  expect(app.shows("id:side-agents")).toBe(false);
  expect(app.accessibility("id:side-agent-worker-1")?.selected ?? false).toBe(false);
  const ids = shellRowIds(app.layoutTree());
  expect(ids).toHaveLength(2);
  expect(ids.map((id) => app.accessibility(`id:${id}`)?.selected ?? false)).toEqual([false, true]);
});
