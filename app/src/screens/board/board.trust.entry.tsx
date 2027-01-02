// Test entry: the board while two agents sit on Claude Code's trust dialog (v6 F3, board.test.tsx):
// the lead on the numbered form, worker-1 on the cursor list a 0.51 host shows with --ask.
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

export const NUMBERED = " Do you trust the files in this folder?\n\n /home/me/code/app\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit\n";
export const CURSOR =
  " Accessing workspace:\n\n /home/me/code/app\n\n Quick safety check: Is this a project you created or one you trust?\n\n Claude Code'll be able to read, edit, and execute files here.\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n";

const mock = new MockBackend();
// Claude leaves the dialog once answered: the pane shows its prompt line again.
const keys = mock.paneKeys.bind(mock);
mock.paneKeys = (pane: string, k: string[]) => {
  mock.setPaneText(pane, "> \n");
  return keys(pane, k);
};
const store = mountBoard(mock, "board", () => {
  mock.setPaneText("w1:p1", NUMBERED);
  mock.setPaneText("w1:p2", CURSOR);
  void store.checkNeedsInput("w1:p1");
  void store.checkNeedsInput("w1:p2");
});
