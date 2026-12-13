import { ERRORS } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { formatPlurals, interpolate, type LocaleContextValue } from "../../i18n";
import { ar } from "../../i18n/messages/ar";
import { en } from "../../i18n/messages/en";
import {
  canReplay,
  connectionStatus,
  DELIVERY_ERROR_CODES,
  deliveryStatus,
  describeError,
  EVENT_LABELS,
  EVENT_TYPES,
  webhookHost,
} from "./model";

const tFor =
  (catalogue: typeof en | typeof ar, locale: string): LocaleContextValue["t"] =>
  (key, params) =>
    interpolate(formatPlurals(catalogue[key], params, locale), params);
const tEn = tFor(en, "en");
const tAr = tFor(ar, "ar");

describe("connections model", () => {
  test("every event type the API sends has a label", () => {
    expect(Object.keys(EVENT_LABELS).sort()).toEqual([...EVENT_TYPES].sort());
  });

  test("statuses read as words with a tone", () => {
    expect(connectionStatus({ status: "disabled" })).toEqual({ label: "connections.status.disabled", tone: "error" });
    expect(tEn(connectionStatus({ status: "disabled" }).label)).toBe("Turned off");
    expect(tEn(deliveryStatus({ status: "dead" }).label)).toBe("Failed");
    expect(deliveryStatus({ status: "failed" })).toEqual({ label: "connections.delivery.failed", tone: "warning" });
    expect(tEn(deliveryStatus({ status: "failed" }).label)).toBe("Retrying");
  });

  test("error codes show the errors.ts title and fix", () => {
    expect(describeError("webhook_rejected", tEn)).toEqual({
      title: "The webhook endpoint did not accept the event",
      fix: "Make the endpoint answer with a 2xx status within 10 seconds. The response status is shown with the attempt.",
    });
    expect(describeError("something_new", tEn)).toEqual({ title: "something_new", fix: "" });
    expect(describeError(null, tEn)).toBeUndefined();
  });

  test("the webhook codes read in English exactly as errors.ts words them", () => {
    for (const code of ["webhook_rejected", "webhook_redirected", "webhook_secret_missing", "webhook_stale"] as const) {
      expect(describeError(code, tEn)).toEqual({ title: ERRORS[code].title, fix: ERRORS[code].fix });
    }
  });

  test("webhook host, and which deliveries can be replayed", () => {
    expect(webhookHost("https://hooks.example.com:8443/x?y=1")).toBe("hooks.example.com:8443");
    expect(webhookHost(null)).toBeUndefined();
    expect(canReplay({ status: "dead" })).toBe(true);
    expect(canReplay({ status: "pending" })).toBe(false);
  });
});

test("no delivery problem shows an unfilled {placeholder}, in either language", () => {
  for (const t of [tEn, tAr]) {
    for (const code of DELIVERY_ERROR_CODES) {
      const d = describeError(code, t);
      expect(`${d?.title} ${d?.fix}`, code).not.toMatch(/[{}]/);
    }
  }
});

test("every delivery problem is translated into Arabic", () => {
  for (const code of DELIVERY_ERROR_CODES) {
    expect(describeError(code, tAr)?.title, code).toMatch(/[؀-ۿ]/);
  }
});
