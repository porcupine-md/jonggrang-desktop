// Files, Diff, Git and Memory screens over a mock store (files.entry.tsx).
import { expect, open, test } from "nsh/test";
import { buildTree, globBase, parseDiff, toMemoryNodes } from "./model";
import { WORKING_DIFF } from "./fixtures";

const ENTRY = "./files.entry.tsx";

test("parseDiff: files, status, counts", () => {
  const files = parseDiff(WORKING_DIFF);
  expect(files.map((f) => f.path)).toEqual(["src/login/Form.tsx", "src/login/Form.test.tsx"]);
  expect(files[0].status).toBe("modified");
  expect(files[0].added).toBe(1);
  expect(files[0].removed).toBe(0);
  expect(files[1].status).toBe("added");
  const del = parseDiff("diff --git a/x.rs b/x.rs\ndeleted file mode 100644\n--- a/x.rs\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n");
  expect(del[0].status).toBe("deleted");
  expect(del[0].removed).toBe(1);
  const ren = parseDiff("diff --git a/a.ts b/b.ts\nsimilarity index 100%\nrename from a.ts\nrename to b.ts\n");
  expect(ren[0].status).toBe("renamed");
  expect(ren[0].oldPath).toBe("a.ts");
  expect(ren[0].path).toBe("b.ts");
});

test("fallback tree from paths and globs", () => {
  expect(globBase("src/login/**")).toEqual({ path: "src/login", isGlob: true });
  expect(globBase("README.md")).toEqual({ path: "README.md", isGlob: false });
  const tree = buildTree([{ path: "src/login/Form.tsx" }, { path: "src/api", folder: true }, { path: "AGENTS.md" }]);
  expect(tree.map((n) => n.id)).toEqual(["src/", "AGENTS.md"]);
  expect(tree[0].children.map((n) => n.id)).toEqual(["src/api/", "src/login/"]);
  expect(toMemoryNodes({ nodes: [{ id: "x", kind: "fact", title: "T" }] })[0].title).toBe("T");
});

test("desktop: changes, diff, tree, viewer, by task, history gap", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:files-tree");
  expect(app.texts("id:files-changed").join(" ")).toContain("2 changed");
  expect(app.shows("id:files-tree-gap")).toBe(true);
  expect(app.shows("id:files-search")).toBe(true);
  // Tree built from the diff, the lease (src/login/**) and memory (src/**).
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
  expect(app.texts("id:files-viewer-path").join(" ")).toContain("src/login/Form.tsx");
  // Its changes.
  await app.press("id:files-viewer-diff");
  expect(app.shows("id:files-viewer-diffview")).toBe(true);
  // Open Path… with markdown preview.
  await app.type("id:files-open-path", "README.md");
  await app.press("id:files-open-path-go");
  await app.waitFor("id:files-viewer-markdown");
  await app.press("id:files-md-mode-source");
  expect(app.shows("id:files-viewer-source")).toBe(true);
  // A missing file shows the host's error.
  await app.type("id:files-open-path", "nope.txt");
  await app.press("id:files-open-path-go");
  await app.waitFor("id:files-viewer-error");
  // Changes.
  await app.press("id:files-seg-changes");
  expect(app.shows("id:change-src-login-Form-test-tsx")).toBe(true);
  await app.press("id:change-src-login-Form-tsx");
  expect(app.shows("id:changes-diff")).toBe(true);
  await app.press("id:diff-layout-split");
  // By task.
  await app.press("id:files-seg-tasks");
  await app.press("id:task-commit-api-auth");
  await app.waitFor("id:task-diff");
  expect(app.texts("id:task-diff-title").join(" ")).toContain("api-auth");
  // History: gap hint + per-task commits.
  await app.press("id:files-seg-history");
  expect(app.shows("id:history-gap")).toBe(true);
  expect(app.texts("id:history").join(" ")).toContain("abcdef1");
});

test("phone: changes first, list then diff with back", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:change-src-login-Form-tsx");
  await app.press("id:change-src-login-Form-tsx");
  expect(app.shows("id:changes-diff")).toBe(true);
  expect(app.shows("id:changes-list")).toBe(false);
  await app.press("id:changes-back");
  expect(app.shows("id:changes-list")).toBe(true);
});

test("memory: search, kind filter, detail and links", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.press("id:entry-memory");
  await app.waitFor("id:memory-row-m1");
  expect(app.shows("id:memory-row-m2")).toBe(true);
  await app.press("id:memory-kind-gotcha");
  expect(app.shows("id:memory-row-m2")).toBe(false);
  await app.press("id:memory-kind-all");
  await app.press("id:memory-row-m1");
  await app.waitFor("id:memory-detail-title");
  expect(app.texts("id:memory-detail-title").join(" ")).toContain("Login needs a token");
  await app.press("id:memory-link-m2");
  await app.waitUntil(() => app.texts("id:memory-detail-title").join(" ").includes("Use signals"));
  await app.type("id:memory-query", "login");
  await app.press("id:memory-search");
  await app.waitUntil(() => !app.shows("id:memory-row-m2"));
  expect(app.shows("id:memory-row-m1")).toBe(true);
});
