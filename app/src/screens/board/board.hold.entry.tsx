// Test entry: the v4 fixture board where `search` is cancelled 2.5 s after connect, while the test
// holds the pointer over the board (v6 F5, board.test.tsx "held").
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

const mock = MockBackend.v4();
mountBoard(mock, "board", () => void setTimeout(() => mock.setTaskStatus("search", "cancelled", "task", "cancelled"), 2500));
