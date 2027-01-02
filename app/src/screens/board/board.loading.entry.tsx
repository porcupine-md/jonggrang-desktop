// Test entry: a relaunch (board.test.tsx). team_status answers only after 600 ms, so the board
// must show its loading skeleton first, never the empty-project onboarding. The board then has
// done tasks whose assignees were forgotten: one the host's recent events still name (a9 →
// worker-7), one nobody named (a99).
import { MockBackend, mockData, type Board } from "../../store";
import { mountBoard } from "./entryKit";

const data = mockData();
data.board.tasks = [
  ...data.board.tasks,
  { id: "old-one", title: "Old one", status: "done", assignee: "a9" },
  { id: "older", title: "Older", status: "done", assignee: "a99" },
];
(data.board as Board).events = [{ kind: "agent.stopped", agent: "worker-7", data: { name: "worker-7", delta: { agent: { id: "a9", name: "worker-7", status: "gone" } } } }];
const mock = new MockBackend(data);
const real = mock.teamStatus.bind(mock);
let first = true;
mock.teamStatus = () => {
  if (!first) return real();
  first = false;
  return new Promise((r) => setTimeout(() => r(real()), 600));
};
mountBoard(mock);
