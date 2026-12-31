// Files, Diff, Git and Memory screens over a mock store (files.entry.tsx).
import { expect, open, test } from "nsh/test";
import { buildTree, errorInfo, globBase, hunkRows, isDirty, parseDiff, porcelainStatus, statusEntries, toMemoryNodes } from "./model";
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

test("git model: porcelain, status entries, hunk rows, error codes", () => {
  expect(porcelainStatus(" M")).toBe("modified");
  expect(porcelainStatus("??")).toBe("untracked");
  expect(porcelainStatus("A ")).toBe("added");
  expect(porcelainStatus("UU")).toBe("conflict");
  expect(porcelainStatus("  ")).toBe(null);
  const rows = statusEntries({ staged: [{ path: "a.ts", status: "added" }], unstaged: [{ path: "a.ts", status: "modified" }], untracked: ["n.txt"], conflicted: [] });
  expect(rows.map((r) => r.key)).toEqual(["staged:a.ts", "unstaged:a.ts", "untracked:n.txt"]);
  expect(isDirty({ staged: [], unstaged: [], untracked: ["n.txt"], conflicted: [] })).toBe(false);
  const h = hunkRows({ old_start: 3, new_start: 3, lines: [" a", "-b", "+c", " d"] });
  expect(h.map((r) => `${r.kind}:${r.oldNo ?? ""}:${r.newNo ?? ""}`)).toEqual(["context:3:3", "remove:4:", "add::4", "context:5:5"]);
  const dirty = errorInfo(new Error("git_branch_switch: the working tree has changes: commit or stash them first"));
  expect(dirty.code).toBe("refused");
  expect(dirty.dirty).toBe(true);
  expect(errorInfo(new Error("[confirm_denied] the user said no")).code).toBe("confirm_denied");
  expect(errorInfo(new Error("confirm_timeout: git_commit: nobody answered")).message).toBe("nobody answered");
  expect(errorInfo(new Error("unsupported: unknown tool: grep")).code).toBe("unsupported");
});

test("desktop: files_list tree, grep, viewer, structured changes, history", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:tree-src");
  expect(app.shows("id:files-tree-gap")).toBe(false);
  await app.waitUntil(() => app.texts("id:files-changed").join(" ").includes("4 changed"));
  // Lazy folders.
  await app.press("id:tree-src");
  await app.waitFor("id:tree-src-login");
  await app.press("id:tree-src-login");
  await app.waitFor("id:tree-src-login-Form-tsx");
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
  expect(app.texts("id:files-viewer-path").join(" ")).toContain("src/login/Form.tsx");
  // Search in files.
  await app.press("id:files-search");
  await app.type("id:grep-query", "LoginForm");
  await app.press("id:grep-go");
  await app.waitFor("id:grep-hit-0");
  expect(app.texts("id:grep-count").join(" ")).toContain("5 matches");
  expect(app.texts("id:grep-results").join(" ")).toContain("src/app.tsx:1");
  await app.press("id:grep-hit-0");
  await app.waitFor("id:files-viewer-source");
  // Open Path… with markdown preview.
  await app.type("id:files-open-path", "README.md");
  await app.press("id:files-open-path-go");
  await app.waitFor("id:files-viewer-markdown");
  // Changes: git_status areas (untracked too), structured diff.
  await app.press("id:files-seg-changes");
  await app.waitFor("id:change-staged-src-login-Form-test-tsx");
  expect(app.shows("id:change-untracked-NOTES-txt")).toBe(true);
  expect(app.texts("id:changes-branch").join(" ")).toContain("main");
  await app.waitFor("id:diff-file-src-login-Form-tsx");
  await app.press("id:change-unstaged-src-ui-Field-tsx");
  await app.waitUntil(() => app.texts("id:changes-detail-title").join(" ").includes("Field.tsx"));
  await app.waitFor("id:diff-file-src-ui-Field-tsx");
  expect(app.shows("id:diff-file-src-login-Form-tsx")).toBe(false);
  await app.press("id:change-untracked-NOTES-txt");
  await app.waitFor("id:changes-untracked");
  // Full mode: actions show, no host confirm.
  expect(app.shows("id:commit-box")).toBe(true);
  // By task stays.
  await app.press("id:files-seg-tasks");
  await app.press("id:task-commit-api-auth");
  await app.waitFor("id:task-diff");
  // History: git_log + branches.
  await app.press("id:files-seg-history");
  await app.waitFor("id:commit-9f2c1e7");
  expect(app.shows("id:history-gap")).toBe(false);
  await app.press("id:commit-9f2c1e7");
  expect(app.texts("id:commit-detail-subject").join(" ")).toContain("ui-field");
  await app.press("id:branch-current");
  await app.waitFor("id:branch-feat-oauth");
});

test("control: stage, unstage, commit waits for the host, dirty branch switch by code", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.press("id:entry-control");
  await app.press("id:files-seg-changes");
  await app.waitFor("id:stage-src-login-Form-tsx");
  await app.press("id:stage-src-login-Form-tsx");
  await app.waitFor("id:change-staged-src-login-Form-tsx");
  await app.press("id:unstage-src-login-Form-tsx");
  await app.waitFor("id:change-unstaged-src-login-Form-tsx");
  await app.type("id:commit-message", "Add the form test");
  await app.press("id:commit-go");
  await app.waitFor("id:commit-pending");
  expect(app.texts("id:commit-pending").join(" ")).toContain("waiting for approval on host");
  await app.waitFor("id:commit-done");
  expect(app.shows("id:change-staged-src-login-Form-test-tsx")).toBe(false);
  // A dirty tree: the host refuses the switch; the error shows by its code.
  await app.press("id:files-seg-history");
  await app.waitFor("id:branch-dirty");
  await app.press("id:branch-current");
  await app.press("id:branch-switch-feat-oauth");
  await app.waitFor("id:branch-error");
  expect(app.texts("id:branch-error-code").join(" ")).toContain("refused");
  expect(app.texts("id:branch-error").join(" ")).toContain("commit or stash");
});

test("read-only: no stage, commit or branch switch", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.press("id:entry-readonly");
  await app.press("id:files-seg-changes");
  await app.waitFor("id:change-unstaged-src-login-Form-tsx");
  await app.waitUntil(() => !app.shows("id:commit-box"));
  expect(app.shows("id:stage-src-login-Form-tsx")).toBe(false);
  expect(app.shows("id:unstage-src-login-Form-test-tsx")).toBe(false);
  await app.press("id:files-seg-history");
  await app.press("id:branch-current");
  await app.waitFor("id:branch-feat-oauth");
  expect(app.shows("id:branch-switch-feat-oauth")).toBe(false);
});

test("old host: partial tree, diff-based changes, history gap", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:tree-src");
  await app.press("id:entry-oldhost");
  await app.waitFor("id:files-tree-gap");
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
  await app.press("id:files-seg-changes");
  await app.waitFor("id:change-src-login-Form-test-tsx");
  await app.press("id:files-seg-history");
  expect(app.shows("id:history-gap")).toBe(true);
  expect(app.texts("id:history").join(" ")).toContain("abcdef1");
});

test("phone: changes list then diff with back; history list then detail", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.waitFor("id:change-unstaged-src-login-Form-tsx");
  await app.press("id:change-unstaged-src-login-Form-tsx");
  await app.waitFor("id:changes-detail");
  expect(app.shows("id:changes-list")).toBe(false);
  await app.press("id:changes-back");
  expect(app.shows("id:changes-list")).toBe(true);
  await app.press("id:files-seg-history");
  await app.waitFor("id:commit-9f2c1e7");
  await app.press("id:commit-9f2c1e7");
  await app.waitFor("id:commit-detail-subject");
  expect(app.shows("id:history-list")).toBe(false);
  await app.press("id:commit-back");
  expect(app.shows("id:history-list")).toBe(true);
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
