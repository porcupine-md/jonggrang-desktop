// Files, Diff, Git and Memory screens over a mock store (files.entry.tsx).
import { expect, open, test } from "nsh/test";
import { buildTree, errorInfo, globBase, globMatch, groupChanges, hunkRows, isDirty, mergeChanges, orderChanges, orderedGroups, parseDiff, patchHunks, porcelainStatus, splitRows, statusEntries, toMemoryNodes } from "./model";
import { WORKING_DIFF } from "./fixtures";
import { codeIndent } from "./parts";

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
  // A 0.53 `conflict` over a dirty tree is the same refusal; without dirty wording it keeps its own label.
  const conflict = errorInfo(new Error("[conflict] git_branch_switch: the working tree has uncommitted changes: commit or stash them first"));
  expect(conflict.code).toBe("conflict");
  expect(conflict.dirty).toBe(true);
  expect(conflict.label).toBe(dirty.label);
  const touched = errorInfo(new Error("[conflict] fs_write: the task already touched the file"));
  expect(touched.code).toBe("conflict");
  expect(touched.dirty).toBe(false);
  expect(touched.label).toBe("Not possible right now");
  expect(errorInfo(new Error("[not_running] team_status: not running: start the team")).code).toBe("not_running");
  // A 0.52 host's bare dirty text still reads as a refusal.
  expect(errorInfo(new Error("[failed] git_branch_switch: uncommitted changes")).dirty).toBe(true);
  expect(errorInfo(new Error("[confirm_denied] the user said no")).code).toBe("confirm_denied");
  expect(errorInfo(new Error("confirm_timeout: git_commit: nobody answered")).message).toBe("nobody answered");
  expect(errorInfo(new Error("unsupported: unknown tool: grep")).code).toBe("unsupported");
});

test("diff code: a wrapped row hangs under its indent", () => {
  expect(codeIndent("    const x = 1;")).toEqual({ cols: 4, rest: "const x = 1;" });
  expect(codeIndent("\t  y")).toEqual({ cols: 6, rest: "y" });
  expect(codeIndent("plain")).toEqual({ cols: 0, rest: "plain" });
  expect(codeIndent("   ")).toEqual({ cols: 0, rest: "   " });
});

test("v3 model: glob match, grouping per task, hunks, split rows", () => {
  expect(globMatch("src/login/**", "src/login/Form.tsx")).toBe(true);
  expect(globMatch("src/login/**", "src/loginx/a.ts")).toBe(false);
  expect(globMatch("src/*.ts", "src/a.ts")).toBe(true);
  expect(globMatch("src/*.ts", "src/x/a.ts")).toBe(false);
  expect(globMatch("**/*.md", "README.md")).toBe(true);
  expect(globMatch("src/ui", "src/ui/Field.tsx")).toBe(true);
  const files = mergeChanges(
    { staged: [{ path: "src/login/Form.test.tsx", status: "added" }], unstaged: [{ path: "src/login/Form.tsx", status: "modified" }], untracked: ["NOTES.txt"], conflicted: [] },
    [{ path: "src/login/Form.tsx", status: "modified", binary: false, additions: 3, deletions: 1, hunks: [] }],
  );
  expect(files.map((f) => `${f.path}:${f.status}:${f.added ?? "-"}:${f.staged ? "s" : ""}${f.unstaged ? "u" : ""}`)).toEqual([
    "src/login/Form.test.tsx:added:-:s",
    "src/login/Form.tsx:modified:3:u",
    "NOTES.txt:untracked:-:u",
  ]);
  const groups = groupChanges(files, [{ glob: "src/login/**", holder: "worker-1", task: "login-form" }], [{ id: "login-form", title: "Login form" }]);
  expect(groups.map((g) => `${g.task}:${g.title}:${g.agent}:${g.files.length}`)).toEqual(["login-form:Login form:worker-1:2", "null:Not leased:null:1"]);
  // Change order inside a group: modified before added, never staged-first.
  expect(orderChanges(files).map((f) => f.path)).toEqual(["src/login/Form.tsx", "src/login/Form.test.tsx", "NOTES.txt"]);
  expect(orderedGroups(groups)[0].files.map((f) => f.path)).toEqual(["src/login/Form.tsx", "src/login/Form.test.tsx"]);
  const hunks = patchHunks(WORKING_DIFF);
  expect(hunks.map((h) => `${h.old_start}/${h.new_start}:${h.lines.length}`)).toEqual(["1/1:3", "0/1:1"]);
  const split = splitRows(hunkRows({ old_start: 1, new_start: 1, lines: [" a", "-b", "-c", "+B", " d"] }));
  expect(split.map((r) => `${r.left?.text ?? "_"}|${r.right?.text ?? "_"}`)).toEqual(["a|a", "b|B", "c|_", "d|d"]);
});

test("desktop: changes grouped per task, committed, unified/split diff, footer", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:change-group-login-form");
  expect(app.texts("id:changes-title").join(" ")).toContain("Changes");
  expect(app.texts("id:changes-total").join(" ")).toMatch(/\+\d+/);
  expect(app.texts("id:change-group-login-form").join(" ")).toContain("Login form");
  expect(app.texts("id:change-group-login-form").join(" ")).toContain("worker-1 · 2 files");
  expect(app.shows("id:change-group-ui-field")).toBe(true);
  expect(app.shows("id:change-group-unleased")).toBe(true);
  expect(app.shows("id:change-NOTES-txt")).toBe(true);
  // The list has no staging controls and no commit block.
  expect(app.shows("id:stage-src-login-Form-tsx")).toBe(false);
  expect(app.shows("id:staged-src-login-Form-test-tsx")).toBe(false);
  expect(app.shows("id:commit-box")).toBe(false);
  // Committed section from the report.
  await app.waitFor("id:committed-api-auth");
  expect(app.texts("id:committed-api-auth").join(" ")).toContain("abcdef1");
  expect(app.texts("id:committed-api-auth").join(" ")).toContain("awaiting approval");
  // Diff pane: the first file by default; pick Form.tsx.
  await app.press("id:change-src-login-Form-tsx");
  await app.waitUntil(() => app.texts("id:diff-path").join(" ").includes("src/login/Form.tsx"));
  expect(app.texts("id:diff-owner").join(" ")).toContain("worker-1 · Login form");
  await app.waitFor("id:diff-file-src-login-Form-tsx-lines-hunk-0");
  expect(app.texts("id:diff-footer-note").join(" ")).toContain("worker-1 leases src/login/** · commits when login-form passes its gate");
  expect(app.shows("id:diff-open-agent")).toBe(true);
  // Split layout.
  await app.press("id:diff-layout-split");
  await app.waitFor("id:diff-file-src-login-Form-tsx-lines-hunk-0");
  await app.press("id:diff-layout-unified");
  // Unleased file.
  await app.press("id:change-NOTES-txt");
  await app.waitFor("id:diff-file-NOTES-txt-untracked");
  expect(app.texts("id:diff-footer-note").join(" ")).toContain("No task leases this file");
  // A task commit's diff.
  await app.press("id:committed-api-auth");
  await app.waitFor("id:diff-file-src-api-auth-rs");
  expect(app.texts("id:diff-footer-note").join(" ")).toContain("abcdef1 · worker-2 · awaiting approval");
  // Open in editor → the viewer.
  await app.press("id:change-src-login-Form-tsx");
  await app.press("id:diff-open-editor");
  await app.waitFor("id:files-viewer-source");
  expect(app.texts("id:files-viewer-path").join(" ")).toContain("src/login/Form.tsx");
});

test("desktop: by task, commits with branches, browse with grep and markdown", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:change-group-login-form");
  // By task: a task's uncommitted files stacked.
  await app.press("id:files-seg-tasks");
  await app.press("id:task-group-login-form");
  await app.waitFor("id:diff-file-src-login-Form-test-tsx");
  expect(app.texts("id:diff-path").join(" ")).toContain("Login form");
  // Commits: git_log + branches.
  await app.press("id:files-seg-commits");
  await app.waitFor("id:commit-9f2c1e7");
  await app.press("id:commit-9f2c1e7");
  expect(app.texts("id:commit-detail-subject").join(" ")).toContain("ui-field");
  await app.press("id:branch-current");
  await app.waitFor("id:branch-feat-oauth");
  // Browse: files_list tree, grep, Open path with markdown.
  await app.press("id:files-browse");
  await app.waitFor("id:tree-src");
  expect(app.shows("id:files-tree-gap")).toBe(false);
  await app.press("id:tree-src");
  await app.waitFor("id:tree-src-login");
  await app.press("id:tree-src-login");
  await app.waitFor("id:tree-src-login-Form-tsx");
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
  await app.press("id:files-search");
  await app.type("id:grep-query", "LoginForm");
  await app.press("id:grep-go");
  await app.waitFor("id:grep-hit-0");
  expect(app.texts("id:grep-count").join(" ")).toContain("5 matches");
  await app.type("id:files-open-path", "README.md");
  await app.press("id:files-open-path-go");
  await app.waitFor("id:files-viewer-markdown");
});

test("control: stage, unstage, commit waits for the host, dirty branch switch by code", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.press("id:entry-control");
  await app.waitFor("id:commit-open");
  await app.press("id:commit-open");
  await app.waitFor("id:commit-box");
  await app.waitFor("id:stage-src-login-Form-tsx");
  await app.press("id:stage-src-login-Form-tsx");
  await app.waitFor("id:unstage-src-login-Form-tsx");
  expect(app.shows("id:staged-src-login-Form-tsx")).toBe(true);
  await app.press("id:unstage-src-login-Form-tsx");
  await app.waitFor("id:stage-src-login-Form-tsx");
  await app.type("id:commit-message", "Add the form test");
  await app.press("id:commit-go");
  await app.waitFor("id:commit-pending");
  expect(app.texts("id:commit-pending").join(" ")).toContain("Waiting for approval on host");
  await app.waitFor("id:commit-done");
  await app.waitUntil(() => !app.shows("id:commit-file-src-login-Form-test-tsx"));
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:commit-box"));
  // A dirty tree: the host refuses the switch; the error shows by its code.
  await app.press("id:files-seg-commits");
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
  await app.waitFor("id:change-src-login-Form-tsx");
  await app.waitUntil(() => !app.shows("id:commit-open"));
  expect(app.shows("id:commit-box")).toBe(false);
  expect(app.shows("id:stage-src-login-Form-tsx")).toBe(false);
  expect(app.shows("id:unstage-src-login-Form-test-tsx")).toBe(false);
  await app.press("id:files-seg-commits");
  await app.press("id:branch-current");
  await app.waitFor("id:branch-feat-oauth");
  expect(app.shows("id:branch-switch-feat-oauth")).toBe(false);
});

test("old host: diff-based changes, partial tree, history gap", async () => {
  const app = await open(ENTRY, { width: 1200, height: 800, platform: "linux" });
  await app.waitFor("id:change-group-login-form");
  await app.press("id:entry-oldhost");
  await app.waitFor("id:change-src-login-Form-test-tsx");
  expect(app.shows("id:stage-src-login-Form-tsx")).toBe(false);
  await app.press("id:change-src-login-Form-tsx");
  await app.waitFor("id:diff-file-src-login-Form-tsx-lines-hunk-0");
  await app.press("id:files-seg-commits");
  expect(app.shows("id:history-gap")).toBe(true);
  expect(app.texts("id:history").join(" ")).toContain("abcdef1");
  await app.press("id:files-browse");
  await app.waitFor("id:files-tree-gap");
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
});

test("phone: own header, changes card, continuous diff, prev/next, commit sheet, by task, browse", async () => {
  const app = await open(ENTRY, { width: 390, height: 844, platform: "linux" });
  await app.waitFor("id:change-src-login-Form-tsx");
  // Header: ‹, centred Changes over project · machine · branch, ⋯.
  expect(app.texts("id:files-title").join(" ")).toContain("Changes");
  await app.waitUntil(() => app.texts("id:files-subtitle").join(" ").includes("app · devbox"));
  expect(app.shows("id:files-back")).toBe(true);
  expect(app.shows("id:files-more")).toBe(true);
  expect(app.texts("id:files-seg").join(" ")).toContain("Changes · 4");
  expect(app.shows("id:files-seg-commits")).toBe(false);
  // No staging and no commit box in the list.
  expect(app.shows("id:stage-src-login-Form-tsx")).toBe(false);
  expect(app.shows("id:commit-box")).toBe(false);
  // Every file's diff, one after another.
  await app.waitFor("id:mobile-diff");
  expect(app.shows("id:mobile-diff-src-login-Form-tsx")).toBe(true);
  expect(app.shows("id:mobile-diff-src-login-Form-test-tsx")).toBe(true);
  expect(app.shows("id:mobile-diff-src-ui-Field-tsx")).toBe(true);
  expect(app.texts("id:diff-pos").join(" ")).toContain("1 of 4");
  await app.press("id:diff-next");
  await app.waitUntil(() => app.texts("id:diff-pos").join(" ").includes("2 of 4"));
  await app.press("id:diff-prev");
  await app.waitUntil(() => app.texts("id:diff-pos").join(" ").includes("1 of 4"));
  await app.press("id:change-NOTES-txt");
  await app.waitUntil(() => app.texts("id:diff-pos").join(" ").includes("4 of 4"));
  await app.waitFor("id:mobile-diff-body-src-login-Form-tsx-lines-hunk-0");
  // The hunk header wraps inside the phone instead of being cut.
  const hunk = app.layout("id:mobile-diff-body-src-login-Form-tsx-lines-hunk-0")!;
  const hunkText = app.layout("id:mobile-diff-body-src-login-Form-tsx-lines-hunk-0-text")!;
  expect(hunkText.x + hunkText.width).toBeLessThanOrEqual(hunk.x + hunk.width + 0.5);
  expect(hunk.height).toBeGreaterThanOrEqual(hunkText.height);
  // ⋯ → Commit… opens the sheet with the staging controls.
  await app.press("id:files-more");
  await app.press("text:Commit…");
  await app.waitFor("id:commit-box");
  await app.waitFor("id:commit-file-src-login-Form-tsx");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:commit-box"));
  // By task.
  await app.press("id:files-seg-tasks");
  await app.press("id:task-group-login-form");
  await app.waitFor("id:mobile-task-diff");
  // Browse: tree then the file with back.
  await app.press("id:files-seg-browse");
  await app.waitFor("id:tree-src");
  await app.press("id:tree-src");
  await app.waitFor("id:tree-src-login");
  await app.press("id:tree-src-login");
  await app.waitFor("id:tree-src-login-Form-tsx");
  await app.press("id:tree-src-login-Form-tsx");
  await app.waitFor("id:files-viewer-source");
  await app.press("id:files-viewer-back");
  await app.waitFor("id:tree-src");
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
