// Test entry: first run on a 0.50 host (harness_status, host_info `path`); see testApp.tsx.
import { MockBackend, MOCK_TOOLS_050, mockData } from "../../store";
import { mountFirstRun } from "./testApp";

const backend = new MockBackend(mockData());
backend.tools = [...backend.tools, ...MOCK_TOOLS_050];
mountFirstRun(backend);
