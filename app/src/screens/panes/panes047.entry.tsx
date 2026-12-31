// Test entry: the panes harness over a mock that refuses the pane stream like
// a 0.47 host, so the view falls back to pane_read polling (panes.test.tsx).
import { mountPanes } from "./harness";

mountPanes({ host047: true });
