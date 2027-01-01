// Test entry: the empty board while the lead sits on Claude Code's trust dialog (v6 F1, F12,
// board.test.tsx). The goal is held until the lead is trusted, then sent; the lead answers with
// a task a moment later, so the board shows "lead is planning · 1 task so far".
import { MockBackend, mockData } from "../../store";
import { mountBoard } from "./entryKit";
// As board.trust.entry.tsx (importing it would mount its board too).
const NUMBERED = " Do you trust the files in this folder?\n\n /home/me/code/app\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit\n";

const data = mockData();
data.board.tasks = [];
data.board.leases = [];
data.tasks = {};
const mock = new MockBackend(data);
const keys = mock.paneKeys.bind(mock);
mock.paneKeys = (pane: string, k: string[]) => {
  mock.setPaneText(pane, "> \n");
  return keys(pane, k);
};
const prompt = mock.agentPrompt.bind(mock);
mock.agentPrompt = (agent: string, text: string, wait?: number, how?: Parameters<typeof prompt>[3]) => {
  const r = prompt(agent, text, wait, how);
  if (agent === "lead") setTimeout(() => void mock.taskAdd({ id: "plan-1", title: "First planned step" }), 150);
  return r;
};
const store = mountBoard(mock, "board", () => {
  mock.setPaneText("w1:p1", NUMBERED);
  void store.checkNeedsInput("w1:p1");
});
