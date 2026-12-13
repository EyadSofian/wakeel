import { describe, expect, test } from "vitest";
import { listParams } from "./conversations-api";

describe("listParams", () => {
  test("All sends only the page size", () => {
    expect(listParams({ filter: "all", search: "" }, undefined)).toBe("limit=30");
  });

  test("Problems and Handed off map to the API's flags", () => {
    expect(listParams({ filter: "problems", search: "" }, undefined)).toBe("limit=30&hasError=true");
    expect(listParams({ filter: "handed_off", search: "" }, undefined)).toBe("limit=30&handedOff=true");
  });

  test("an Arabic search is trimmed and encoded, and the cursor continues the list", () => {
    const params = new URLSearchParams(listParams({ filter: "all", search: "  طلبي رقم 10482 " }, "abc"));
    expect(params.get("search")).toBe("طلبي رقم 10482");
    expect(params.get("cursor")).toBe("abc");
  });

  test("a search longer than the API accepts is cut to 250 characters, never refused", () => {
    const params = new URLSearchParams(listParams({ filter: "all", search: "م".repeat(300) }, undefined));
    expect(params.get("search")).toHaveLength(250);
  });

  test("a blank search is not sent", () => {
    expect(listParams({ filter: "all", search: "   " }, undefined)).toBe("limit=30");
  });
});
