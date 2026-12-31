// Fixtures shared by files.entry.tsx and files.test.tsx (no mount here).
export const WORKING_DIFF = [
  "diff --git a/src/login/Form.tsx b/src/login/Form.tsx",
  "index 111..222 100644",
  "--- a/src/login/Form.tsx",
  "+++ b/src/login/Form.tsx",
  "@@ -1,2 +1,3 @@",
  ' import { signal } from "nsh";',
  '+const email = signal("");',
  " export function Form() {}",
  "diff --git a/src/login/Form.test.tsx b/src/login/Form.test.tsx",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/src/login/Form.test.tsx",
  "@@ -0,0 +1 @@",
  '+test("form");',
  "",
].join("\n");
