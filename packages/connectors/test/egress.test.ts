import { describe, expect, it } from "vitest";
import { egressHttpPort } from "../src/egress";

describe("egress port", () => {
  it("sends the request to egress with the workspace and decodes the answer", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const port = egressHttpPort({
      egressUrl: "http://egress:8080/",
      egressToken: "t",
      workspaceId: "ws_1",
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({
            status: 201,
            headers: [["Content-Type", "application/json"]],
            body: Buffer.from('{"ok":1}').toString("base64"),
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });
    const out = await port({ url: "https://erp.example.test/jsonrpc", method: "PATCH", body: "{}" });
    expect(out).toEqual({ status: 201, headers: { "content-type": "application/json" }, text: '{"ok":1}' });
    expect(calls[0]?.url).toBe("http://egress:8080/v1/fetch");
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      workspaceId: "ws_1",
      url: "https://erp.example.test/jsonrpc",
      method: "PATCH",
      redirect: "manual",
    });
  });

  it("throws when egress refuses", async () => {
    const port = egressHttpPort({
      egressUrl: "http://egress",
      egressToken: "t",
      workspaceId: "ws_1",
      fetchImpl: (async () => new Response("blocked", { status: 403 })) as unknown as typeof fetch,
    });
    await expect(port({ url: "https://10.0.0.1/", method: "GET" })).rejects.toThrow("403");
  });
});
