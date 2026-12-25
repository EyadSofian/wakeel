import type { Channel, IntegrationConnection } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { CONNECTABLE_KINDS } from "../inbox/model";
import { integrationProviders } from "../workspace/integration-provider-copy";
import { appAddress, byUrgency, CATALOG, type CatalogEntry, channelState, matches } from "./model";

const channel = (over: Partial<Channel>) =>
  ({
    id: "chn_1",
    kind: "whatsapp",
    name: "Sales",
    status: "active",
    health: "healthy",
    createdAt: "2026-12-01",
    ...over,
  }) as Channel;
const app = (over: Partial<IntegrationConnection>) =>
  ({
    id: "int_1",
    provider: "odoo",
    name: "ERP",
    status: "connected",
    settings: {},
    createdAt: "2026-12-01",
    ...over,
  }) as IntegrationConnection;

describe("the catalogue", () => {
  const entries = CATALOG.flatMap((g): readonly CatalogEntry[] => g.entries);

  test("offers every channel and app that can be connected, once each", () => {
    const offered = (type: CatalogEntry["type"]) =>
      entries.filter((e) => e.type === type && !("soon" in e && e.soon)).map((e) => e.id);
    expect(offered("channel").sort()).toEqual([...CONNECTABLE_KINDS].sort());
    expect(offered("app").sort()).toEqual([...integrationProviders].sort());
  });
});

describe("a channel's state", () => {
  test("a stopped channel says so, and stays quiet only when nothing is wrong with it", () => {
    expect(channelState(channel({ status: "paused" }))).toEqual({
      tone: "neutral",
      label: "inbox.channelStatus.paused",
    });
    expect(channelState(channel({ status: "paused", health: "error" })).tone).toBe("warning");
    expect(channelState(channel({ status: "disconnected" })).tone).toBe("warning");
  });

  test.each([
    ["healthy", "success"],
    ["warning", "warning"],
    ["error", "error"],
    ["unknown", "neutral"],
  ] as const)("a running channel that is %s shows %s", (health, tone) => {
    expect(channelState(channel({ health }))).toEqual({ tone, label: `inbox.health.${health}` });
  });
});

test("what needs a person comes first, the rest in the order it was connected", () => {
  const rows = byUrgency([
    { type: "app", item: app({ id: "int_new", createdAt: "2026-12-09" } as never) },
    { type: "channel", item: channel({ id: "chn_old", createdAt: "2026-12-02" } as never) },
    { type: "app", item: app({ id: "int_unreachable", status: "error" } as never) },
    { type: "channel", item: channel({ id: "chn_broken", health: "error" } as never) },
  ]);
  expect(rows.map((r) => r.item.id)).toEqual(["chn_broken", "int_unreachable", "chn_old", "int_new"]);
});

test("a connection's address is the fact that tells it apart", () => {
  expect(appAddress(app({ settings: { url: "https://erp.example.test" } }))).toBe("erp.example.test");
  expect(appAddress(app({ provider: "database", settings: { host: "db.example.test", database: "shop" } }))).toBe(
    "db.example.test / shop",
  );
  expect(appAddress(app({ settings: {} }))).toBeUndefined();
});

test("a search matches every word, in any order and case, in either language", () => {
  expect(matches("", "WhatsApp")).toBe(true);
  expect(matches("sheets google", "Google Sheets", undefined)).toBe(true);
  expect(matches("واتساب", "خط واتساب للمبيعات")).toBe(true);
  expect(matches("odoo", "Zoho CRM")).toBe(false);
  expect(matches("mail", "E-mail")).toBe(true);
  expect(matches("sap", "WhatsApp")).toBe(false);
  expect(matches("مبيعات", "خط المبيعات")).toBe(true);
});
