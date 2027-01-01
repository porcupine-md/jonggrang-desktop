// Test entry: first run on a host where a project was just started (v6 F9): it is newest and
// running, among an older running one and two stopped projects both named feat-test; see testApp.tsx.
import { MockBackend, mockData } from "../../store";
import { mountFirstRun } from "./testApp";

const backend = new MockBackend(mockData());
backend.data.projects.projects.push(
  { name: "feat-test", path: "/home/me/a/feat-test", running: false, last_used: 50 },
  { name: "feat-test", path: "/home/me/b/feat-test", running: false, last_used: 40 },
  { name: "tally", path: "/home/me/code/tally", running: true, last_used: 100 },
);
mountFirstRun(backend);
