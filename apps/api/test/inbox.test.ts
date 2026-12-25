import { randomBytes } from "node:crypto";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-112 to 114: the inbox routes. Who may do what (owner, agent, viewer), channel secrets never
 * returned, the simulator path from a customer message to a queued reply, and audit entries without
 * message text.
 */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack({ inbox: true });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `i-${randomBytes(4).toString("hex")}`;
const su = (q: string, params: unknown[] = []) => superuserQuery(stack.pg.urls, q, params);

async function team() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Inbox", slug: slug() })).json().id as string;
  const join = async (role: "agent" | "viewer"): Promise<Browser> => {
    const member = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: member.email, role });
    expect(inv.statusCode, inv.body).toBe(201);
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await member.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    return member;
  };
  return { owner, ws, agent: await join("agent"), viewer: await join("viewer"), base: `/v1/workspaces/${ws}` };
}

async function simulator(t: Awaited<ReturnType<typeof team>>) {
  const res = await t.owner.send("POST", `${t.base}/channels`, { kind: "simulator", name: "Try it" });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().channel.id as string;
}

describe("channels", () => {
  test("only an owner or admin manages them; a created channel never returns provider secrets", async () => {
    const t = await team();
    const body = {
      kind: "whatsapp",
      name: "Sales line",
      settings: { phoneNumberId: "109" },
      secrets: { accessToken: "tok-canary", appSecret: "app-canary" },
    };
    expect((await t.agent.send("POST", `${t.base}/channels`, body)).statusCode).toBe(403);
    expect((await t.viewer.send("POST", `${t.base}/channels`, body)).statusCode).toBe(403);
    const res = await t.owner.send("POST", `${t.base}/channels`, body);
    expect(res.statusCode, res.body).toBe(201);
    const { channel, setup } = res.json();
    expect(channel).toMatchObject({
      kind: "whatsapp",
      hasSecrets: true,
      webhookUrl: expect.stringMatching(/\/hooks\/whatsapp\/v1\/chn_/),
    });
    expect(setup.verifyToken).toEqual(expect.any(String));
    for (const text of [
      res.body,
      (await t.agent.get(`${t.base}/channels`)).body,
      (await t.owner.get(`${t.base}/channels`)).body,
    ]) {
      expect(text).not.toContain("tok-canary");
      expect(text).not.toContain("app-canary");
    }
    const again = await t.owner.send("POST", `${t.base}/channels/${channel.id}/setup`);
    expect(again.json().verifyToken).toBe(setup.verifyToken);
    expect(again.body).not.toContain("app-canary");
    const actions = (await su("select action, meta::text as meta from audit_log where workspace_id = $1 order by at", [
      t.ws,
    ])) as { action: string; meta: string }[];
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(["channel.created", "channel.setup_revealed"]));
    expect(JSON.stringify(actions)).not.toContain("canary");
  });

  test("a kind with no driver yet is refused with the list of what is available", async () => {
    const t = await team();
    const res = await t.owner.send("POST", `${t.base}/channels`, { kind: "telegram", name: "Bot" });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain("whatsapp");
  });

  test("the health check reaches the provider through the port and stores the result", async () => {
    const t = await team();
    const created = await t.owner.send("POST", `${t.base}/channels`, {
      kind: "messenger",
      name: "Page",
      settings: { accountId: "page-1" },
      secrets: { accessToken: "t", appSecret: "s" },
    });
    const id = created.json().channel.id;
    const check = await t.owner.send("POST", `${t.base}/channels/${id}/check`);
    expect(check.json()).toMatchObject({ health: "healthy" });
    expect((await t.owner.get(`${t.base}/channels`)).json().data[0].health).toBe("healthy");
  });
});

describe("contacts", () => {
  test("agents write them, viewers only read, a duplicate phone is a clear conflict", async () => {
    const t = await team();
    const made = await t.agent.send("POST", `${t.base}/contacts`, {
      displayName: "مي أحمد",
      phone: "+20 101 234 5678",
    });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({ phoneE164: "+201012345678", language: "ar" });
    expect((await t.viewer.send("POST", `${t.base}/contacts`, { displayName: "x" })).statusCode).toBe(403);
    expect((await t.viewer.get(`${t.base}/contacts`)).statusCode).toBe(200);
    const dup = await t.agent.send("POST", `${t.base}/contacts`, { displayName: "تاني", phone: "00201012345678" });
    expect(dup.json().code).toBe("contact_phone_taken");
    const found = await t.owner.get(`${t.base}/contacts?search=${encodeURIComponent("+٢٠١٠١٢٣٤٥٦٧٨")}`);
    expect(found.json().data).toHaveLength(1);
    const bad = await t.agent.send("POST", `${t.base}/contacts`, { displayName: "x", phone: "abc" });
    expect(bad.json().code).toBe("invalid_phone");
  });

  test("another workspace cannot read them", async () => {
    const a = await team();
    const b = await team();
    const made = await a.owner.send("POST", `${a.base}/contacts`, { displayName: "سري" });
    expect((await b.owner.get(`${b.base}/contacts/${made.json().id}`)).statusCode).toBe(404);
    expect((await b.owner.get(`${a.base}/contacts`)).statusCode).toBe(404);
  });
});

describe("a conversation from the simulator", () => {
  test("a customer writes, an agent claims and replies, and the send is queued once", async () => {
    const t = await team();
    const channelId = await simulator(t);
    const sim = await t.agent.send("POST", `${t.base}/inbox/simulator/messages`, {
      channelId,
      customer: "c1",
      name: "مي",
      text: "عايزة أسأل عن الكورس",
    });
    expect(sim.statusCode, sim.body).toBe(202);
    const threadId = sim.json().threadId as string;

    const unassigned = (await t.agent.get(`${t.base}/inbox/threads?view=unassigned`)).json();
    expect(unassigned.data).toHaveLength(1);
    expect(unassigned.data[0]).toMatchObject({
      id: threadId,
      displayName: "مي",
      handler: "unassigned",
      unread: 1,
      preview: "عايزة أسأل عن الكورس",
    });
    expect((await t.agent.get(`${t.base}/inbox/counts`)).json()).toMatchObject({ unassigned: 1, mine: 0 });

    expect((await t.viewer.send("POST", `${t.base}/inbox/threads/${threadId}/claim`)).statusCode).toBe(403);
    expect((await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/claim`)).statusCode).toBe(200);
    expect((await t.owner.send("POST", `${t.base}/inbox/threads/${threadId}/claim`)).json().code).toBe(
      "thread_already_owned",
    );

    const detail = (await t.agent.get(`${t.base}/inbox/threads/${threadId}`)).json();
    const reply = { clientKey: "key-route-0001", body: "أهلا بيك", seenSeq: detail.lastSeq };
    stack.inbox.outbound.length = 0;
    const first = await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/messages`, reply);
    expect(first.statusCode, first.body).toBe(202);
    const second = await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/messages`, reply);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ replayed: true, outboundId: first.json().outboundId });
    expect(stack.inbox.outbound).toEqual([first.json().outboundId]);

    expect(
      (
        await t.viewer.send("POST", `${t.base}/inbox/threads/${threadId}/messages`, {
          ...reply,
          clientKey: "key-route-0002",
        })
      ).statusCode,
    ).toBe(403);
    // Claimed by the agent: only its owner and the managers still see it, in the list and by its id.
    expect((await t.viewer.get(`${t.base}/inbox/threads/${threadId}`)).statusCode).toBe(404);
    expect((await t.owner.get(`${t.base}/inbox/threads/${threadId}`)).statusCode).toBe(200);

    const mine = (await t.agent.get(`${t.base}/inbox/threads?view=mine`)).json();
    expect(mine.data[0]).toMatchObject({ id: threadId, handler: "member", lastDirection: "outbound" });
    const after = (await t.agent.get(`${t.base}/inbox/threads/${threadId}`)).json();
    expect(after.messages.at(-1)).toMatchObject({
      authorType: "member",
      body: "أهلا بيك",
      delivery: { state: "queued" },
    });
  });

  test("a reply after new activity warns once; notes stay out of the messages; resolve and the next message reopen", async () => {
    const t = await team();
    const channelId = await simulator(t);
    const threadId = (
      await t.agent.send("POST", `${t.base}/inbox/simulator/messages`, { channelId, customer: "c2", text: "one" })
    ).json().threadId as string;
    await t.agent.send("POST", `${t.base}/inbox/simulator/messages`, { channelId, customer: "c2", text: "two" });
    const warn = await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/messages`, {
      clientKey: "key-warn-0001",
      body: "hi",
      seenSeq: 1,
    });
    expect(warn.json().code).toBe("new_activity_since_open");
    const ok = await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/messages`, {
      clientKey: "key-warn-0001",
      body: "hi",
      seenSeq: 1,
      confirmedNewActivity: true,
    });
    expect(ok.statusCode).toBe(202);

    expect(
      (await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/notes`, { body: "VIP", mentions: [] }))
        .statusCode,
    ).toBe(201);
    const detail = (await t.agent.get(`${t.base}/inbox/threads/${threadId}`)).json();
    expect(detail.notes.map((n: { body: string }) => n.body)).toEqual(["VIP"]);
    expect(detail.messages.some((m: { body: string | null }) => m.body === "VIP")).toBe(false);

    const resolved = await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/resolve`, {
      category: "won",
      summary: "Booked",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect((await t.agent.get(`${t.base}/inbox/threads?view=resolved`)).json().data).toHaveLength(1);
    expect(
      (await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/resolve`, { category: "won" })).json().code,
    ).toBe("cycle_resolved");
    await t.agent.send("POST", `${t.base}/inbox/simulator/messages`, { channelId, customer: "c2", text: "three" });
    expect((await t.agent.get(`${t.base}/inbox/threads/${threadId}`)).json().cycles).toHaveLength(2);
    const audit = (await su("select action from audit_log where workspace_id = $1", [t.ws])) as { action: string }[];
    expect(audit.map((a) => a.action)).toContain("thread.resolved");
    expect(JSON.stringify(await su("select meta::text from audit_log where workspace_id = $1", [t.ws]))).not.toContain(
      "Booked",
    );
  });

  test("assign is for managers; an agent without it cannot move someone else's thread", async () => {
    const t = await team();
    const channelId = await simulator(t);
    const threadId = (
      await t.agent.send("POST", `${t.base}/inbox/simulator/messages`, { channelId, customer: "c3", text: "hi" })
    ).json().threadId as string;
    const members = (await t.owner.get(`${t.base}/members`)).json().data as { id: string; userId: string }[];
    const agentMember = members.find((m) => m.userId === t.agent.userId)?.id;
    expect(
      (await t.agent.send("POST", `${t.base}/inbox/threads/${threadId}/assign`, { membershipId: agentMember }))
        .statusCode,
    ).toBe(403);
    expect(
      (await t.owner.send("POST", `${t.base}/inbox/threads/${threadId}/assign`, { membershipId: agentMember }))
        .statusCode,
    ).toBe(200);
    expect((await t.agent.get(`${t.base}/inbox/threads?view=mine`)).json().data).toHaveLength(1);
  });

  test("a teammate's thread is not found for an agent, whatever they try on it", async () => {
    const t = await team();
    const channelId = await simulator(t);
    const sent = await t.owner.send("POST", `${t.base}/inbox/simulator/messages`, {
      channelId,
      customer: "v-1",
      text: "hello",
    });
    const thread = `${t.base}/inbox/threads/${sent.json().threadId}`;
    expect((await t.agent.get(thread)).statusCode).toBe(200);
    expect((await t.owner.send("POST", `${thread}/claim`)).statusCode).toBe(200);
    const made = await t.owner.send("POST", `${thread}/messages`, { clientKey: "client-key-1", body: "Hi" });
    expect(made.statusCode, made.body).toBe(202);
    await su("update outbound_messages set state = 'failed' where id = $1", [made.json().outboundId]);
    const contact = await t.agent.send("POST", `${t.base}/contacts`, { displayName: "Visitor" });

    expect((await t.agent.get(thread)).statusCode).toBe(404);
    const attempts: [string, unknown][] = [
      [`${thread}/messages`, { clientKey: "client-key-2", body: "Mine now" }],
      [`${thread}/notes`, { body: "note" }],
      [`${thread}/claim`, undefined],
      [`${thread}/pending`, undefined],
      [`${thread}/snooze`, { untilReply: true }],
      [`${thread}/resolve`, { category: "resolved" }],
      [`${thread}/resume-ai`, undefined],
      [`${thread}/link-contact`, { contactId: contact.json().id }],
      [`${thread}/read`, { seq: 1 }],
      [`${t.base}/inbox/outbound/${made.json().outboundId}/retry`, { confirmUnknown: false }],
    ];
    for (const [url, body] of attempts) expect((await t.agent.send("POST", url, body)).statusCode, url).toBe(404);
    expect((await t.owner.get(thread)).statusCode).toBe(200);
  });

  test("a reply that names attachments is refused with a reason", async () => {
    const t = await team();
    const channelId = await simulator(t);
    const sent = await t.owner.send("POST", `${t.base}/inbox/simulator/messages`, {
      channelId,
      customer: "v-1",
      text: "hello",
    });
    const res = await t.owner.send("POST", `${t.base}/inbox/threads/${sent.json().threadId}/messages`, {
      clientKey: "client-key-1",
      body: "See the file",
      attachmentIds: ["iatt_01m9es2j2qzp9vvvrfg07epa01"],
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain("attachmentIds");
  });

  async function withThread() {
    const t = await team();
    const channelId = await simulator(t);
    const sent = await t.owner.send("POST", `${t.base}/inbox/simulator/messages`, {
      channelId,
      customer: "v-1",
      text: "hello",
    });
    return { ...t, channelId, thread: `${t.base}/inbox/threads/${sent.json().threadId}` };
  }
  const pdf = { fileName: "الجدول.pdf", mimeType: "application/pdf", sizeBytes: 4 };

  test("a file is announced, uploaded, checked, then sent with the reply", async () => {
    const t = await withThread();
    expect((await t.viewer.send("POST", `${t.thread}/attachments`, pdf)).statusCode).toBe(403);
    const refused = await t.agent.send("POST", `${t.thread}/attachments`, { ...pdf, mimeType: "text/html" });
    expect(refused.statusCode).toBe(400);
    const big = await t.agent.send("POST", `${t.thread}/attachments`, { ...pdf, sizeBytes: 11 * 1024 * 1024 });
    expect(big.body).toContain("too_large");

    const made = await t.agent.send("POST", `${t.thread}/attachments`, pdf);
    expect(made.statusCode, made.body).toBe(201);
    const { attachment, upload } = made.json();
    const complete = `${t.base}/inbox/attachments/${attachment.id}/complete`;
    expect((await t.agent.send("POST", complete)).json().code).toBe("upload_incomplete");
    const reply = { clientKey: "key-file-0001", body: "", attachmentIds: [attachment.id] };
    expect((await t.agent.send("POST", `${t.thread}/messages`, reply)).statusCode).toBe(400);

    const key = new URL(upload.url).href.replace(/^memory:\/\/put\//, "").split("?")[0] as string;
    await stack.objectStore.put(key, new Uint8Array(4), "application/pdf");
    // Another member cannot finish or send what this one uploaded.
    expect((await t.owner.send("POST", complete)).statusCode).toBe(404);
    expect((await t.agent.send("POST", complete)).json()).toMatchObject({ status: "stored" });
    const sent = await t.agent.send("POST", `${t.thread}/messages`, reply);
    expect(sent.statusCode, sent.body).toBe(202);
    const url = await t.agent.get(`${t.base}/inbox/attachments/${attachment.id}/url`);
    expect(url.json().url).toContain(key);

    // The knowledge base's file routes do not open a customer conversation's file.
    const [file] = (await su("select file_id from inbox_attachments where id = $1", [attachment.id])) as {
      file_id: string;
    }[];
    expect((await t.owner.get(`${t.base}/files/${file?.file_id}/download`)).statusCode).toBe(404);
  });

  test("templates are listed after a sync, which only an admin may run", async () => {
    const t = await withThread();
    const made = await t.owner.send("POST", `${t.base}/channels`, {
      kind: "whatsapp",
      name: "Line",
      settings: { phoneNumberId: "109" },
      secrets: { accessToken: "t", appSecret: "s" },
    });
    const templates = `${t.base}/channels/${made.json().channel.id}/templates`;
    expect((await t.agent.get(templates)).json()).toEqual({ data: [], nextCursor: null });
    expect((await t.agent.send("POST", `${templates}/sync`)).statusCode).toBe(403);
    expect((await t.owner.send("POST", `${templates}/sync`)).json().code).toBe("template_account_missing");
    // A channel without templates says so instead of showing an empty list as success.
    const none = await t.owner.send("POST", `${t.base}/channels/${t.channelId}/templates/sync`);
    expect(none.json().code).toBe("template_not_sendable");
  });

  test("a conversation is assigned only to someone who can reply", async () => {
    const t = await withThread();
    const members = (await su("select id, role from memberships where workspace_id = $1", [t.ws])) as {
      id: string;
      role: string;
    }[];
    const id = (role: string) => members.find((x) => x.role === role)?.id;
    const assign = (membershipId: unknown) => t.owner.send("POST", `${t.thread}/assign`, { membershipId });
    expect((await assign(id("agent"))).statusCode).toBe(200);
    expect((await assign(id("viewer"))).statusCode).toBe(400);
    expect((await assign(null)).statusCode).toBe(200);
    // The same person, once they may open Studio only (ADR-136): nobody would see the conversation.
    await su("update memberships set access = 'studio' where id = $1", [id("agent")]);
    expect((await assign(id("agent"))).statusCode).toBe(400);
    await su("update memberships set access = 'desk' where id = $1", [id("agent")]);
    expect((await assign(id("agent"))).statusCode).toBe(200);
    expect((await assign(null)).statusCode).toBe(200);
    const other = await team();
    const theirs = (await su("select id from memberships where workspace_id = $1 and role = 'agent'", [other.ws])) as {
      id: string;
    }[];
    expect((await assign(theirs[0]?.id)).statusCode).toBe(400);
  });

  test("another workspace's thread is not found, not forbidden", async () => {
    const a = await team();
    const b = await team();
    const channelId = await simulator(a);
    const threadId = (
      await a.owner.send("POST", `${a.base}/inbox/simulator/messages`, { channelId, customer: "c", text: "hi" })
    ).json().threadId as string;
    expect((await b.owner.get(`${a.base}/inbox/threads/${threadId}`)).statusCode).toBe(404);
    expect((await b.owner.get(`${b.base}/inbox/threads/${threadId}`)).statusCode).toBe(404);
    expect((await b.owner.send("POST", `${b.base}/inbox/threads/${threadId}/claim`)).statusCode).toBe(404);
  });
});
