import { describe, expect, test } from "vitest";
import {
  downloadSharePointFile,
  type GraphHttp,
  type GraphRequest,
  listSharePointFiles,
  SHAREPOINT_MAX_FILE_BYTES,
  SHAREPOINT_RESTRICTED_GROUP,
  type SharePointConfig,
  sharepointAccessGroups,
  sharepointToken,
  siteKey,
} from "../src/index";

/** ADR-087 §6 (8.20): SharePoint through Microsoft Graph, app-only, every call through the http port. */

const enc = new TextEncoder();
const ok = (body: unknown, status = 200) => ({ status, headers: {}, body: enc.encode(JSON.stringify(body)) });

const config: SharePointConfig = {
  siteUrl: "https://contoso.sharepoint.com/sites/HR",
  library: "Documents",
  folder: "Policies",
  tenantId: "00000000-0000-0000-0000-000000000001",
  clientId: "00000000-0000-0000-0000-000000000002",
  syncPermissions: false,
  maxFiles: 100,
};

const item = (name: string, path: string, extra: Record<string, unknown> = {}) => ({
  id: `item-${name}`,
  name,
  file: {},
  size: 1000,
  webUrl: `https://contoso.sharepoint.com/sites/HR/Shared%20Documents${path}/${name}`,
  cTag: `c-${name}`,
  parentReference: { path: `/drive/root:${path}` },
  lastModifiedDateTime: "2026-12-01T10:00:00Z",
  ...extra,
});

function graph(pages: unknown[][]) {
  const seen: GraphRequest[] = [];
  const http: GraphHttp = async (r) => {
    seen.push(r);
    if (r.url.includes("/sites/contoso.sharepoint.com:/sites/HR")) return ok({ id: "site-1" });
    if (r.url.includes("/sites/site-1/drives")) return ok({ value: [{ id: "drive-9", name: "Documents" }] });
    const m = /page=(\d+)/.exec(r.url);
    const n = m ? Number(m[1]) : 0;
    return ok({
      value: pages[n] ?? [],
      ...(n + 1 < pages.length ? { "@odata.nextLink": `https://graph.microsoft.com/v1.0/next?page=${n + 1}` } : {}),
    });
  };
  return { http, seen };
}

describe("sharepointToken", () => {
  test("asks for an app-only Graph token; the secret travels only in the form body", async () => {
    const seen: GraphRequest[] = [];
    const token = await sharepointToken(
      async (r) => {
        seen.push(r);
        return ok({ access_token: "tok-1", token_type: "Bearer" });
      },
      config,
      "s3cret",
    );
    expect(token).toBe("tok-1");
    expect(seen[0]?.method).toBe("POST");
    expect(seen[0]?.url).toBe(`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`);
    expect(new URLSearchParams(seen[0]?.body).get("client_secret")).toBe("s3cret");
    expect(new URLSearchParams(seen[0]?.body).get("scope")).toBe("https://graph.microsoft.com/.default");
    expect(seen[0]?.url).not.toContain("s3cret");
  });

  test("a refused app fails with a code and a fix, and the error never carries the secret", async () => {
    const error = await sharepointToken(
      async () => ok({ error: "invalid_client", error_description: "s3cret bad" }, 401),
      config,
      "s3cret",
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "source_fetch_failed" });
    expect(JSON.stringify(error)).not.toContain("s3cret");
    expect(String((error as Error).message)).not.toContain("s3cret");
  });
});

describe("siteKey", () => {
  test("turns a site address into Graph's site key, and refuses anything that is not SharePoint", () => {
    expect(siteKey("https://contoso.sharepoint.com/sites/HR/")).toBe("contoso.sharepoint.com:/sites/HR");
    expect(siteKey("https://contoso.sharepoint.com")).toBe("contoso.sharepoint.com");
    expect(() => siteKey("https://evil.example.com/sites/HR")).toThrow(
      expect.objectContaining({ code: "validation_failed" }),
    );
    expect(() => siteKey("http://contoso.sharepoint.com/sites/HR")).toThrow();
  });
});

describe("listSharePointFiles", () => {
  test("walks every page of the library's delta, inside the folder only, files only", async () => {
    const g = graph([
      [item("leave.pdf", "/Policies"), item("notes.txt", "/Other"), { id: "folder-1", name: "Policies", folder: {} }],
      [item("سياسة الإجازات.docx", "/Policies/Arabic"), item("gone.pdf", "/Policies", { deleted: {} })],
    ]);
    const listing = await listSharePointFiles(g.http, "tok", config);
    expect(listing.files.map((f) => [f.name, f.folder])).toEqual([
      ["leave.pdf", "/Policies"],
      ["سياسة الإجازات.docx", "/Policies/Arabic"],
    ]);
    expect(listing.files[0]).toMatchObject({ driveId: "drive-9", itemId: "item-leave.pdf", cTag: "c-leave.pdf" });
    expect(g.seen.every((r) => r.headers["authorization"] === "Bearer tok")).toBe(true);
  });

  test("skips with a reason what it cannot read: unsupported types, files over 5 MB, past the limit", async () => {
    const g = graph([
      [
        item("a.pdf", "/Policies"),
        item("photo.png", "/Policies"),
        item("huge.pdf", "/Policies", { size: SHAREPOINT_MAX_FILE_BYTES + 1 }),
        item("b.pdf", "/Policies"),
      ],
    ]);
    const listing = await listSharePointFiles(g.http, "tok", { ...config, maxFiles: 1 });
    expect(listing.files.map((f) => f.name)).toEqual(["a.pdf"]);
    expect(listing.skipped).toEqual([
      { name: "photo.png", reason: "unsupported_type" },
      { name: "huge.pdf", reason: "too_large" },
      { name: "b.pdf", reason: "over_limit" },
    ]);
  });

  test("a missing library is a failure that names it", async () => {
    const g = graph([[]]);
    await expect(listSharePointFiles(g.http, "tok", { ...config, library: "Policies Library" })).rejects.toMatchObject({
      code: "source_fetch_failed",
    });
  });

  test("without a folder the whole library is listed", async () => {
    const g = graph([[item("root.pdf", ""), item("deep.pdf", "/a/b")]]);
    const listing = await listSharePointFiles(g.http, "tok", { ...config, folder: undefined });
    expect(listing.files.map((f) => [f.name, f.folder])).toEqual([
      ["root.pdf", "/"],
      ["deep.pdf", "/a/b"],
    ]);
  });
});

describe("sharepointAccessGroups (fail closed)", () => {
  const file = { driveId: "d", itemId: "i", name: "x.pdf", webUrl: "", cTag: "", folder: "/", size: 1, modifiedAt: "" };
  const perms = (value: unknown[]) => async () => ok({ value });

  test("Entra and site groups become access groups", async () => {
    const groups = await sharepointAccessGroups(
      perms([
        { roles: ["read"], grantedToV2: { group: { id: "g-hr" } } },
        { roles: ["write"], grantedToV2: { siteGroup: { displayName: "HR Members" } } },
        { roles: ["owner"], grantedToIdentitiesV2: [{ group: { id: "g-admins" } }] },
      ]),
      "tok",
      file,
    );
    expect(groups).toEqual(["entra:g-admins", "entra:g-hr", "sharepoint:HR Members"]);
  });

  test("an organisation-wide link opens the file to everyone", async () => {
    expect(
      await sharepointAccessGroups(perms([{ roles: ["read"], link: { scope: "organization" } }]), "tok", file),
    ).toEqual([]);
  });

  test("a file shared only with named people is hidden, not opened", async () => {
    expect(
      await sharepointAccessGroups(perms([{ roles: ["read"], grantedToV2: { user: { id: "u1" } } }]), "tok", file),
    ).toEqual([SHAREPOINT_RESTRICTED_GROUP]);
  });
});

describe("downloadSharePointFile", () => {
  test("asks Graph for the content with the token and types it by extension", async () => {
    const seen: GraphRequest[] = [];
    const got = await downloadSharePointFile(
      async (r) => {
        seen.push(r);
        return { status: 200, headers: {}, body: enc.encode("%PDF-1.7") };
      },
      "tok",
      { driveId: "d 1", itemId: "i/2", name: "دليل.PDF" },
    );
    expect(seen[0]?.url).toBe("https://graph.microsoft.com/v1.0/drives/d%201/items/i%2F2/content");
    expect(got.mime).toBe("application/pdf");
    expect(got.name).toBe("دليل.PDF");
  });
});

describe("SharePoint failures are codes with a reason, never raw bodies", () => {
  const raw = (status: number, text: string) => async () => ({
    status,
    headers: {},
    body: new TextEncoder().encode(text),
  });

  test.each([
    [404, "{}", "not found in SharePoint"],
    [500, "secret-ish body", "SharePoint answered 500"],
    [200, "<html>not json</html>", "SharePoint sent a response that is not JSON"],
    [403, "{}", "SharePoint refused the app; check its permissions and secret"],
  ])("status %s", async (status, body, message) => {
    const error = await listSharePointFiles(raw(status, body), "tok", config).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "source_fetch_failed" });
    expect(JSON.stringify(error)).toContain(message);
    expect(JSON.stringify(error)).not.toContain("secret-ish");
  });

  test("a token response without a token fails", async () => {
    await expect(sharepointToken(async () => ok({ token_type: "Bearer" }), config, "s")).rejects.toMatchObject({
      code: "source_fetch_failed",
    });
  });

  test("a failed download fails with the status", async () => {
    await expect(
      downloadSharePointFile(raw(502, ""), "tok", { driveId: "d", itemId: "i", name: "a.txt" }),
    ).rejects.toMatchObject({ code: "source_fetch_failed" });
  });

  test("files without a known extension are skipped, and the library name matches in any case", async () => {
    const g = graph([
      [item("README", "/Policies"), item("ok.TXT", "/Policies"), { ...item("x.pdf", "/Policies"), size: undefined }],
    ]);
    const listing = await listSharePointFiles(g.http, "tok", { ...config, library: "documents" });
    expect(listing.files.map((f) => f.name)).toEqual(["ok.TXT", "x.pdf"]);
    expect(listing.skipped).toEqual([{ name: "README", reason: "unsupported_type" }]);
  });

  test("permissions without read access, and anonymous links, are handled", async () => {
    const file = {
      driveId: "d",
      itemId: "i",
      name: "x.pdf",
      webUrl: "",
      cTag: "",
      folder: "/",
      size: 1,
      modifiedAt: "",
    };
    expect(
      await sharepointAccessGroups(
        async () => ok({ value: [{ roles: ["read"], link: { scope: "anonymous" } }] }),
        "tok",
        file,
      ),
    ).toEqual([]);
    expect(
      await sharepointAccessGroups(
        async () => ok({ value: [{ roles: ["sp.full control"], grantedToV2: { group: { id: "g" } } }, {}] }),
        "tok",
        file,
      ),
    ).toEqual([SHAREPOINT_RESTRICTED_GROUP]);
    expect(await sharepointAccessGroups(async () => ok({}), "tok", file)).toEqual([SHAREPOINT_RESTRICTED_GROUP]);
  });

  test("an item outside any root path is treated as the library root", async () => {
    const g = graph([[{ ...item("a.md", ""), parentReference: {} }]]);
    const listing = await listSharePointFiles(g.http, "tok", { ...config, folder: "/" });
    expect(listing.files.map((f) => f.folder)).toEqual(["/"]);
  });
});
