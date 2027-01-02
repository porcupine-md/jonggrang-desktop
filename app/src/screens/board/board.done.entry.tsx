// Test entry: a board whose every task is done (board.test.tsx: the list defaults to All,
// and Ongoing shows its one quiet line).
import { MockBackend, mockData } from "../../store";
import { mountBoard } from "./entryKit";

const data = mockData();
data.board.tasks = data.board.tasks.map((t) => ({ ...t, status: "done" }));
data.board.leases = [];
mountBoard(new MockBackend(data));
