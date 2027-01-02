// Test entry: a long board (v6-PERF C7, board.test.tsx "long board"): 90 queued tasks on top of
// the mock fixture, so the Queued column and the List cap at PAGE with "Show N more".
import { MockBackend, mockData } from "../../store";
import { mountBoard } from "./entryKit";

const data = mockData();
const extra = Array.from({ length: 90 }, (_, i) => {
  const id = `q${String(i + 1).padStart(2, "0")}`;
  return { id, title: `Queued ${i + 1}`, status: "queued" as const };
});
data.board.tasks = [...data.board.tasks, ...extra];
for (const t of extra) data.tasks[t.id] = { ...t, goal: t.title };
mountBoard(new MockBackend(data));
