import { describe, expect, test } from "vitest";
import { retryUrl } from "../src/conversation/MessageBubble";

/** A picture that failed is asked for once more on a fresh request (MessageBubble's Picture). */
describe("retryUrl", () => {
  test("adds a retry parameter, keeping the path and any query", () => {
    expect(retryUrl("https://engosoft.com/web/image/product.template/1109/image_512")).toBe(
      "https://engosoft.com/web/image/product.template/1109/image_512?retry=1",
    );
    expect(retryUrl("https://cdn.example.com/a.webp?w=512")).toBe("https://cdn.example.com/a.webp?w=512&retry=1");
  });

  test("an address that does not parse is left as it is", () => {
    expect(retryUrl("not a url")).toBe("not a url");
  });
});
