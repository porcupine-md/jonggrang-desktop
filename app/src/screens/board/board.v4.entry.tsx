// Test entry: the kanban over the v4 fixture host (an agent in every §2 state; board.test.tsx).
import { MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

mountBoard(MockBackend.v4());
