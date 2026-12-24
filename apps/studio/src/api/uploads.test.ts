import { ApiError, networkProblem, type Problem } from "@wakeel/web/api";
import { expect, test } from "vitest";
import { MAX_FILES, Uploads } from "./uploads";

const file = (name: string) => new File(["x"], name, { type: "image/png" });
const settle = () => new Promise((r) => setTimeout(r, 0));

test("a file belongs to its conversation and becomes ready with its stored id", async () => {
  const uploads = new Uploads(async (_ws, _thread, f) => `iatt_${f.name}`);
  expect(uploads.add("ws", "thr_a", [file("a.png")])).toBe(true);
  expect(uploads.get("thr_a")[0]?.state).toBe("uploading");
  expect(uploads.get("thr_b")).toEqual([]);
  await settle();
  expect(uploads.get("thr_a")[0]).toMatchObject({ state: "ready", attachmentId: "iatt_a.png" });
});

test("a refusal keeps the api's reason, and a retry can succeed", async () => {
  let fail = true;
  const refused = { ...networkProblem(), status: 422, errors: [{ path: "sizeBytes", code: "too_large", message: "" }] };
  const uploads = new Uploads(async () => {
    if (fail) throw new ApiError(refused);
    return "iatt_1";
  });
  uploads.add("ws", "thr_a", [file("a.png")]);
  await settle();
  const [failed] = uploads.get("thr_a");
  expect(failed).toMatchObject({ state: "failed", reason: "too_large" });
  fail = false;
  uploads.retry("ws", "thr_a", failed?.key as string);
  await settle();
  expect(uploads.get("thr_a")[0]).toMatchObject({ state: "ready" });
});

test("a full plan is said in the api's words, a lost connection is not", async () => {
  const full = { ...networkProblem(), status: 402, code: "plan_limit_reached", title: "Storage is full" } as Problem;
  const answers = [full, networkProblem()];
  const uploads = new Uploads(async () => {
    throw new ApiError(answers.shift() as Problem);
  });
  uploads.add("ws", "thr_a", [file("a.png"), file("b.png")]);
  await settle();
  const [limit, lost] = uploads.get("thr_a");
  expect(limit?.problem?.title).toBe("Storage is full");
  expect(lost).toMatchObject({ state: "failed", reason: "failed" });
  expect(lost?.problem).toBeUndefined();
});

test("a file removed while it uploads does not come back, and a full reply takes no more", async () => {
  const uploads = new Uploads(async () => "iatt_1");
  uploads.add("ws", "thr_a", [file("a.png")]);
  uploads.remove("thr_a", [uploads.get("thr_a")[0]?.key as string]);
  await settle();
  expect(uploads.get("thr_a")).toEqual([]);
  expect(
    uploads.add(
      "ws",
      "thr_a",
      Array.from({ length: MAX_FILES + 1 }, (_, i) => file(`${i}`)),
    ),
  ).toBe(false);
  expect(uploads.get("thr_a")).toHaveLength(MAX_FILES);
});
