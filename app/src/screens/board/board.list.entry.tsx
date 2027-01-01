// Test entry: the grouped list board at any width over the offline mock store (board.test.tsx).
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

mountBoard(new MockBackend(), "list");
