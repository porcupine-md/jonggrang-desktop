// Machines screens over the mock store (machines.entry.tsx).
import { expect, open, test } from "nsh/test";

const ENTRY = "./machines.entry.tsx";
const joined = (app: { texts(s?: string | null): string[] }, sel: string) => app.texts(sel).join(" ");

test("lists saved machines, connects and picks a project", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox");
  expect(joined(app, "id:machine-devbox-state")).toContain("not connected");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:project-app");
  expect(joined(app, "id:machine-devbox-state")).toContain("online");
  expect(joined(app, "id:project-app")).toContain("team running");
  await app.press("id:project-app");
  expect(joined(app, "id:harness-current")).toBe("project:devbox:app");
  await app.waitFor("id:project-agent-worker-1");
  expect(app.shows("id:screen-machine-page")).toBe(true);
  expect(joined(app, "id:project-needs-you")).toContain("api-auth");
  await app.press("id:project-agent-worker-1");
  expect(joined(app, "id:harness-current")).toBe("agent:devbox:app:worker-1");
});

test("machine page: projects, sessions, disconnect", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox-connect");
  await app.press("id:machine-devbox-connect");
  await app.waitFor("id:machine-devbox-open");
  await app.press("id:machine-devbox-open");
  expect(joined(app, "id:harness-current")).toBe("machine:devbox");
  await app.waitFor("id:machine-page-sessions");
  expect(joined(app, "id:machine-page-projects")).toContain("app");
  expect(joined(app, "id:machine-page-pairing")).toContain("mode full");
  await app.press("id:machine-page-disconnect");
  await app.waitFor("id:machine-page-connect");
  expect(joined(app, "id:machine-page-state")).toContain("not connected");
});

test("pairs by ticket and code, waiting for approval, then lists it", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  expect(app.shows("id:pairing")).toBe(true);
  await app.press("text:Ticket + code");
  await app.type("id:pair-ticket", "jgt1abcdef");
  await app.type("id:pair-code", "ABCD2345");
  await app.type("id:pair-name", "mbp");
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-waiting");
  await app.waitFor("id:machine-mbp");
  expect(app.shows("id:pairing")).toBe(false);
});

test("pairs from a jonggrang://pair link and shows a refusal", async () => {
  const app = await open(ENTRY, { width: 390, height: 844 });
  await app.press("id:harness-mobile");
  await app.waitFor("id:machines-pair");
  await app.press("id:machines-pair");
  await app.type("id:pair-link", "jonggrang://pair?t=jgt1x&c=ABCD2345");
  await app.waitFor("id:pair-offer");
  expect(joined(app, "id:pair-offer")).toContain("devbox");
  await app.type("id:pair-name", "phone-host");
  await app.press("id:pair-submit");
  await app.waitFor("id:machine-phone-host");
  // A refused code shows the host's text.
  await app.press("id:harness-fail-pair");
  await app.press("id:machines-pair");
  await app.press("text:Ticket + code");
  await app.type("id:pair-ticket", "jgt1zz");
  await app.type("id:pair-code", "BAD00000");
  await app.press("id:pair-submit");
  await app.waitFor("id:pair-error");
  expect(joined(app, "id:pair-error")).toContain("pairing code expired");
});

test("forget asks first, then removes the machine; no machines shows pairing", async () => {
  const app = await open(ENTRY, { width: 1200, height: 900, platform: "linux" });
  await app.waitFor("id:machine-devbox-forget");
  await app.press("id:machine-devbox-forget");
  expect(app.shows("id:machine-devbox-confirm")).toBe(true);
  await app.press("id:machine-devbox-forget-no");
  expect(app.shows("id:machine-devbox-confirm")).toBe(false);
  await app.press("id:machine-devbox-forget");
  await app.press("id:machine-devbox-forget-yes");
  await app.waitFor("id:pairing");
  expect(app.shows("id:machine-devbox")).toBe(false);
});
