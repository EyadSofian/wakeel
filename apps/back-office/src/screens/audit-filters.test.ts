import { describe, expect, test } from "vitest";
import { auditQuery, EMPTY_AUDIT_FILTERS, hasAuditFilters, workspaceIdProblem } from "./audit-filters";

const WS = "ws_01m9jhrgda85jdpatsg9p9x001";

describe("auditQuery", () => {
  test("nothing set sends nothing", () => {
    expect(auditQuery(EMPTY_AUDIT_FILTERS)).toEqual({});
    expect(hasAuditFilters(EMPTY_AUDIT_FILTERS)).toBe(false);
  });

  test("a person, an action and a valid workspace pass through", () => {
    const filters = { ...EMPTY_AUDIT_FILTERS, actor: "usr_1", action: "user.suspend", workspace: ` ${WS} ` };
    expect(auditQuery(filters)).toEqual({ actorUserId: "usr_1", action: "user.suspend", targetWorkspaceId: WS });
    expect(hasAuditFilters(filters)).toBe(true);
  });

  test("a half-typed workspace id is not sent, and says why", () => {
    const filters = { ...EMPTY_AUDIT_FILTERS, workspace: "ws_01m9" };
    expect(auditQuery(filters)).toEqual({});
    expect(workspaceIdProblem(filters.workspace)).toBe(true);
    expect(workspaceIdProblem("")).toBe(false);
    expect(workspaceIdProblem(WS)).toBe(false);
  });

  test("dates are whole UTC days: from at the start of its day, to at the start of the day after", () => {
    const query = auditQuery({ ...EMPTY_AUDIT_FILTERS, from: "2026-12-01", to: "2026-12-31" });
    expect(query).toEqual({ from: "2026-12-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
  });

  test("a date that is not a date is dropped", () => {
    expect(auditQuery({ ...EMPTY_AUDIT_FILTERS, from: "2026-13-45", to: "soon" })).toEqual({});
  });
});
