// Test entry: the phone board list while two agents sit on Claude Code's trust dialog (v6 F3,
// board.test.tsx); the lead's keys are refused, so Trust all trusts only worker-1 and the
// lead stays in the banner and in the error toast. Constants copied from board.trust.entry.tsx
// (importing another entry would mount its board too).
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

const NUMBERED = " Do you trust the files in this folder?\n\n /home/me/code/app\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit\n";

const mock = new MockBackend();
const keys = mock.paneKeys.bind(mock);
mock.paneKeys = (pane: string, k: string[]) => {
  if (pane === "w1:p1") return Promise.reject(new Error("refused: pane_keys denied by policy"));
  mock.setPaneText(pane, "> \n");
  return keys(pane, k);
};
const store = mountBoard(mock, "list", () => {
  mock.setPaneText("w1:p1", NUMBERED);
  mock.setPaneText("w1:p2", NUMBERED);
  void store.checkNeedsInput("w1:p1");
  void store.checkNeedsInput("w1:p2");
});
