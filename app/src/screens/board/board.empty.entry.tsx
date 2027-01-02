// Test entry: the empty board (§3.6, 08-empty-board.png): a team with a lead and no tasks.
import { MockBackend, mockData } from "../../store";
import { mountBoard } from "./entryKit";

const data = mockData();
data.board.tasks = [];
data.board.leases = [];
data.tasks = {};
mountBoard(new MockBackend(data));
