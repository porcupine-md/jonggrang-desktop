// Test entry: the board (kanban on desktop, list on phone) over the offline mock store (board.test.tsx).
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

mountBoard(new MockBackend());
