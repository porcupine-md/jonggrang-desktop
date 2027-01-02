// Test entry: the board over the mock store in read-only mode (board.test.tsx).
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

const mock = new MockBackend();
mountBoard(mock, "board", () => setTimeout(() => mock.setConn({ mode: "read-only" }), 20));
