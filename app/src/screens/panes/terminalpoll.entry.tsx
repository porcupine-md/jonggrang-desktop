// Test entry: terminal.entry.tsx on a host without the pane stream (polled).
import { mountTerminal } from "./terminalHarness";

mountTerminal({ poll: true });
