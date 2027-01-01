// Test entry: first run on a host without harness_status (0.49); see testApp.tsx.
import { MockBackend, mockData } from "../../store";
import { mountFirstRun } from "./testApp";

mountFirstRun(new MockBackend(mockData()));
