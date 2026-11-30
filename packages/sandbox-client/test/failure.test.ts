import { AppError } from "@wakeel/contracts";
import { expect, test } from "vitest";
import { failure } from "../src/client";

test("a tool failure the model can fix carries its detail, not only the title", () => {
  const frame = failure(new AppError("validation_failed", {}, { detail: "Write code as { code: { eq: value } }." }));
  expect(frame.error).toEqual({
    code: "validation_failed",
    message: "Some fields are not valid: Write code as { code: { eq: value } }.",
  });
});

test("an internal error keeps its detail out of tenant code", () => {
  const frame = failure(new AppError("internal_error", {}, { detail: "QuickJS could not load" }));
  expect(frame.error.message).not.toContain("QuickJS");
});

test("a throw that is not an AppError says nothing about itself", () => {
  expect(failure(new Error("db password=x")).error).toEqual({ code: "internal_error", message: "the call failed" });
});
