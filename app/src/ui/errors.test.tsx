// The 0.53 structured codes with no finer code of their own: not_running and conflict.
import { expect, test } from "nsh/test";
import { ERROR_LABEL, TEAM_NOT_RUNNING, errorText, isErrorCode, isTeamNotRunning, parseError } from "./errors";

test("errors: not_running is a known code and reads as the team not running", () => {
  const e = new Error("[not_running] agent_prompt: not running: project /p's candi session jg-p is stopped (start it with session_create or jonggrang up)");
  expect(isErrorCode("not_running")).toBe(true);
  expect(parseError(e).code).toBe("not_running");
  expect(parseError(e).message).toBe("not running: project /p's candi session jg-p is stopped (start it with session_create or jonggrang up)");
  expect(isTeamNotRunning(e)).toBe(true);
  expect(errorText(e)).toBe(`${TEAM_NOT_RUNNING}. Start it on the host, then retry.`);
  expect(errorText(e)).not.toContain("[not_running]");
  expect(errorText("not_running: session_list: candi session s is stopped")).toBe(`${TEAM_NOT_RUNNING}. Start it on the host, then retry.`);
  expect(ERROR_LABEL.not_running).toBe("The team isn't running");
});

test("errors: conflict is a known code with a friendly label and the host's words", () => {
  expect(isErrorCode("conflict")).toBe(true);
  expect(parseError("[conflict] lease_release: the lease is held by t3").code).toBe("conflict");
  expect(errorText(new Error("[conflict] lease_release: the lease is held by t3"))).toBe("Not possible right now: the lease is held by t3");
  expect(errorText("[conflict] session_create: the session is running")).toBe(`${ERROR_LABEL.conflict}: the session is running`);
  expect(errorText("[conflict]")).toBe(ERROR_LABEL.conflict);
  expect(isTeamNotRunning("[conflict] session_create: the session is running")).toBe(false);
});
