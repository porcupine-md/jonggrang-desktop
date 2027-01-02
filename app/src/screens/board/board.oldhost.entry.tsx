// Test entry: the list board over the mock store acting as a 0.47 host, which has no
// review_list (board.test.tsx): the Reviews section falls back to `reviews`.
import { MOCK_TOOLS, MockBackend } from "../../store";
import { mountBoard } from "./entryKit";

const mock = new MockBackend();
mock.grantValue = null;
mock.tools = MOCK_TOOLS.filter((t) => t !== "review_list");
mountBoard(mock, "list");
