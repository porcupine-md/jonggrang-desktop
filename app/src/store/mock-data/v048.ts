// Mock data for the 0.48 tools: ANSI colouring of pane text (Claude Code /
// shell look), split trees per tab, a git repo with changes, a file tree,
// grep, the review queue and host info. Used by MockBackend for both the
// small test data and the demo host.

import type {
  Board,
  FileEntry,
  GitBranches,
  GitDiff,
  GitDiffFile,
  GitLog,
  GitStatus,
  HostInfo,
  LayoutInfo,
  LayoutNode,
  Pane,
  ProgramStatus,
  ReviewQueue,
  Tab,
} from "../types";

const ESC = "\x1b[";
const sgr = (codes: string, text: string) => `${ESC}${codes}m${text}${ESC}0m`;

/** Colours one line the way Claude Code and a shell print it. */
export function colorLine(line: string): string {
  if (line.startsWith("⏺ ")) {
    const rest = line.slice(2);
    const m = /^([A-Z][A-Za-z]+)\((.*)\)$/.exec(rest);
    if (m) return `${sgr("32", "⏺")} ${sgr("1", m[1])}(${m[2]})`;
    return `${sgr("37", "⏺")} ${rest}`;
  }
  if (line.startsWith("  ⎿")) return sgr("2", line);
  if (line.startsWith("✻ ")) return sgr("38;5;209", line);
  if (line.startsWith("> ")) return `${sgr("1;36", ">")}${line.slice(1)}`;
  if (/^[╭╰│]/.test(line)) return sgr("38;5;174", line);
  if (/^\s*\d+\s*\+/.test(line) || line.startsWith("+")) return sgr("32", line);
  if (/^\s*\d+\s*-/.test(line) || line.startsWith("-")) return sgr("31", line);
  if (line.startsWith("$ ") || line.startsWith("❯ ")) return `${sgr("1;32", line.slice(0, 1))}${line.slice(1)}`;
  if (/\bok\b|✓|passed/.test(line) && !/FAILED|error/.test(line)) return line.replace(/\bok\b|✓|passed/g, (w) => sgr("32", w));
  if (/FAILED|error(\[|:)|✗|panicked/.test(line)) return sgr("31", line);
  if (/^\s*(Compiling|Finished|Running)\b/.test(line)) return line.replace(/^(\s*)(\w+)/, (_, s, w) => s + sgr("1;32", w));
  if (line.startsWith("warning")) return sgr("33", line);
  return line;
}

/** ANSI-coloured copy of pane text (line by line). */
export function colorize(text: string): string {
  return text
    .split("\n")
    .map((l) => (l ? colorLine(l) : l))
    .join("\n");
}

/** A pane's program status from what the mock knows (agent status or shell). */
export function programStatusOf(p: Pane): ProgramStatus {
  if (p.agent) {
    const st = p.agent.status ?? "unknown";
    const state = st === "error" ? "error" : st;
    return { state, seen: !(state === "done" || state === "error"), source: "agent", app: p.agent.name ? "claude" : null };
  }
  if (p.kind === "board") return { state: "idle", seen: true, source: "process", app: "jonggrang" };
  return { state: "idle", seen: true, source: "process" };
}

/** Fills 0.48 pane fields (program_status, unseen) where the data lacks them. */
export function withProgramStatus(panes: Pane[]): void {
  for (const p of panes) {
    if (!p.program_status) p.program_status = programStatusOf(p);
    if (p.unseen === undefined) p.unseen = !p.program_status.seen;
  }
}

const leaf = (pane: string): LayoutNode => ({ type: "pane", pane });

/** A split tree for `ids`: the first on the left, the rest stacked on the right
 * (three panes: one big left, two stacked), the way candi lays out a team tab. */
export function splitTree(ids: string[]): LayoutNode {
  if (ids.length === 0) return { type: "split", children: [] };
  if (ids.length === 1) return leaf(ids[0]);
  const stack = (rest: string[]): LayoutNode =>
    rest.length === 1
      ? leaf(rest[0])
      : { type: "split", direction: "down", ratio: Math.round((1 / rest.length) * 100) / 100, children: [leaf(rest[0]), stack(rest.slice(1))] };
  return { type: "split", direction: "right", ratio: 0.5, children: [leaf(ids[0]), stack(ids.slice(1))] };
}

export function layoutOf(tab: Tab, panes: Pane[]): LayoutInfo {
  const ids = panes.filter((p) => p.tab === tab.id).map((p) => p.id);
  const focused = panes.find((p) => p.tab === tab.id && p.focused)?.id ?? ids[0] ?? null;
  return {
    tab: tab.id,
    workspace: tab.workspace ?? null,
    label: tab.label ?? null,
    focused_pane: focused,
    zoomed: null,
    panes: ids,
    root: splitTree(ids),
    preset: tab.label === "team" ? { preset: "main-left", board: "none" } : null,
  };
}

/** The split holding `pane` as a direct child (to resize it). */
export function parentSplit(node: LayoutNode, pane: string): LayoutNode | null {
  for (const c of node.children ?? []) {
    if (c.type === "pane" && c.pane === pane) return node;
    const deeper = parentSplit(c, pane);
    if (deeper) return deeper;
  }
  return null;
}

export const clampRatio = (r: number) => Math.min(0.9, Math.max(0.1, Math.round(r * 100) / 100));

// --- git and files ---

const LOGIN_DIFF: GitDiffFile = {
  path: "src/login/Form.tsx",
  status: "modified",
  binary: false,
  additions: 9,
  deletions: 2,
  truncated: false,
  hunks: [
    {
      header: "@@ -12,8 +12,15 @@ export function LoginForm() {",
      old_start: 12,
      old_lines: 8,
      new_start: 12,
      new_lines: 15,
      lines: [
        "   const [email, setEmail] = useState(\"\");",
        "   const [password, setPassword] = useState(\"\");",
        "-  const submit = () => login(email, password);",
        "-  return <form onSubmit={submit}>",
        "+  const [error, setError] = useState<string | null>(null);",
        "+  const submit = async () => {",
        "+    const r = await login(email, password);",
        "+    if (!r.ok) setError(r.message);",
        "+  };",
        "+  return (",
        "+    <form onSubmit={submit} aria-describedby=\"login-error\">",
        "+      {error && <p id=\"login-error\" role=\"alert\">{error}</p>}",
        "+    </form>",
        "   );",
      ],
    },
  ],
};

const FIELD_DIFF: GitDiffFile = {
  path: "src/ui/Field.tsx",
  status: "modified",
  binary: false,
  additions: 2,
  deletions: 0,
  truncated: false,
  hunks: [
    {
      header: "@@ -4,6 +4,8 @@ export interface FieldProps {",
      old_start: 4,
      old_lines: 6,
      new_start: 4,
      new_lines: 8,
      lines: ["   label: string;", "   value: string;", "+  /** Shown under the field, in err. */", "+  error?: string | null;", "   onChange(v: string): void;"],
    },
  ],
};

const NEW_TEST: GitDiffFile = {
  path: "src/login/Form.test.tsx",
  status: "added",
  binary: false,
  additions: 6,
  deletions: 0,
  truncated: false,
  hunks: [
    {
      header: "@@ -0,0 +1,6 @@",
      old_start: 0,
      old_lines: 0,
      new_start: 1,
      new_lines: 6,
      lines: [
        "+import { render } from \"../test\";",
        "+import { LoginForm } from \"./Form\";",
        "+",
        "+test(\"shows the server error\", async () => {",
        "+  expect(render(<LoginForm />).text()).toContain(\"Sign in\");",
        "+});",
      ],
    },
  ],
};

/** A small repo: one staged file, two unstaged, one untracked; on main, one ahead. */
export interface MockGit {
  status: GitStatus;
  /** Diffs by `against`. */
  diffs: { head: GitDiffFile[]; staged: GitDiffFile[]; unstaged: GitDiffFile[] };
  log: GitLog["commits"];
  branches: GitBranches;
  files: FileEntry[];
  contents: Record<string, string>;
}

export function mockGit(): MockGit {
  const commits = [
    ["9f2c1e7", "worker-2", "2026-12-31T18:42:10+07:00", "ui-field: Field component with an error slot"],
    ["4b7a0d3", "worker-1", "2026-12-31T16:05:44+07:00", "scaffold: App shell and router"],
    ["e1d9c55", "lead", "2026-12-31T09:12:00+07:00", "Plan: login, session, auth API"],
    ["0a6f3b2", "me", "2026-12-30T21:30:19+07:00", "Initial commit"],
  ];
  const log = commits.map(([short, author, date, subject], i) => ({
    commit: short + "0".repeat(33),
    short,
    author,
    date,
    parents: i + 1 < commits.length ? [commits[i + 1][0] + "0".repeat(33)] : [],
    subject,
  }));
  const files: FileEntry[] = [
    { path: "src", name: "src", type: "dir", git_changed: true },
    { path: "src/login", name: "login", type: "dir", git_changed: true },
    { path: "src/login/Form.tsx", name: "Form.tsx", type: "file", size: 1184, mtime: 1767182400, git: " M" },
    { path: "src/login/Form.test.tsx", name: "Form.test.tsx", type: "file", size: 212, mtime: 1767182460, git: "A " },
    { path: "src/login/api.ts", name: "api.ts", type: "file", size: 640, mtime: 1767096000 },
    { path: "src/ui", name: "ui", type: "dir", git_changed: true },
    { path: "src/ui/Field.tsx", name: "Field.tsx", type: "file", size: 902, mtime: 1767182300, git: " M" },
    { path: "src/app.tsx", name: "app.tsx", type: "file", size: 455, mtime: 1767010000 },
    { path: "NOTES.txt", name: "NOTES.txt", type: "file", size: 88, mtime: 1767182500, git: "??" },
    { path: "package.json", name: "package.json", type: "file", size: 731, mtime: 1766900000 },
    { path: "README.md", name: "README.md", type: "file", size: 1290, mtime: 1766900000 },
  ];
  const contents: Record<string, string> = {
    "src/login/Form.tsx":
      'import { useState } from "react";\nimport { login } from "./api";\n\nexport function LoginForm() {\n  const [email, setEmail] = useState("");\n  const [password, setPassword] = useState("");\n  const [error, setError] = useState<string | null>(null);\n  // ...\n}\n',
    "src/login/api.ts": 'export async function login(email: string, password: string) {\n  const r = await fetch("/token", { method: "POST" });\n  return r.ok ? { ok: true } : { ok: false, message: await r.text() };\n}\n',
    "src/ui/Field.tsx": "export interface FieldProps {\n  label: string;\n  value: string;\n  error?: string | null;\n  onChange(v: string): void;\n}\n",
    "src/app.tsx": 'import { LoginForm } from "./login/Form";\n\nexport const App = () => <LoginForm />;\n',
    "README.md": "# app\n\nSign-in for the demo product. Run `npm test`.\n",
    "NOTES.txt": "TODO: a11y labels on the login form\nTODO: remember-me checkbox\n",
    "package.json": '{\n  "name": "app",\n  "scripts": { "test": "vitest" }\n}\n',
    "src/login/Form.test.tsx": NEW_TEST.hunks[0].lines.map((l) => l.slice(1)).join("\n") + "\n",
  };
  return {
    status: {
      branch: "main",
      detached: false,
      commit: log[0].commit,
      upstream: "origin/main",
      ahead: 1,
      behind: 0,
      staged: [{ path: "src/login/Form.test.tsx", status: "added" }],
      unstaged: [
        { path: "src/login/Form.tsx", status: "modified" },
        { path: "src/ui/Field.tsx", status: "modified" },
      ],
      untracked: ["NOTES.txt"],
      conflicted: [],
    },
    diffs: { head: [LOGIN_DIFF, FIELD_DIFF, NEW_TEST], staged: [NEW_TEST], unstaged: [LOGIN_DIFF, FIELD_DIFF] },
    log,
    branches: {
      current: "main",
      branches: [
        { name: "main", remote: false, current: true, commit: log[0].short, upstream: "origin/main", ahead: 1, behind: 0, date: log[0].date, subject: log[0].subject },
        { name: "feat/oauth", remote: false, current: false, commit: "7c3e9a1", upstream: "origin/feat/oauth", ahead: 0, behind: 2, date: "2026-12-29T14:00:00+07:00", subject: "oauth: redirect handler (wip)" },
        { name: "origin/main", remote: true, current: false, commit: log[1].short, ahead: 0, behind: 0, date: log[1].date, subject: log[1].subject },
      ],
    },
    files,
    contents,
  };
}

export function diffPage(files: GitDiffFile[], against: string, offset = 0, pageFiles = 20): GitDiff {
  const page = files.slice(offset, offset + pageFiles);
  const next = offset + page.length < files.length ? offset + page.length : null;
  return { against, total_files: files.length, offset, files: page, next_offset: next };
}

/** `review_list` from a board: every approval task, lane `code`, the reviewer if any. */
export function reviewQueueOf(board: Board): ReviewQueue {
  const reviewers = board.agents
    .filter((a) => a.role === "reviewer")
    .map((a) => ({ id: a.id, name: a.name, lane: String(a.focus ?? "code"), harness: a.kind ?? null, status: a.status ?? null, task: (a.task as string) ?? null }));
  const approvals = board.tasks
    .filter((t) => t.status === "approval")
    .map((t, i) => ({
      task: t.id,
      title: t.title,
      assignee: t.assignee ?? null,
      commit: `${t.id}: ${t.title}`,
      lanes: [{ lane: "code", approved: false, reviewer: i === 0 ? (reviewers[0]?.name ?? null) : null, since: i === 0 && reviewers[0] ? 1767182400 : null }],
    }));
  return { project: board.project ?? null, approvals, reviewers };
}

export function hostInfoOf(machine: string, mode: string | undefined): HostInfo {
  return {
    host: machine,
    version: "0.48.0",
    os: "linux",
    arch: "x86_64",
    uptime_secs: 273_600,
    mode: (mode as HostInfo["mode"]) ?? "full",
    device: "jonggrang-desktop (linux)",
    paired_devices: ["pixel-9 (android)", "macbook (macos)"],
  };
}
