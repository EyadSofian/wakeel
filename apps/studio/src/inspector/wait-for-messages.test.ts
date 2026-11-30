import { describe, expect, test } from "vitest";
import { seededDraft } from "../canvas/store/fixtures.test-utils";
import { createCanvasStore, isDirty } from "../canvas/store/store";
import { WAIT_CHOICES, waitChoices } from "./WaitForMessagesField";

/** The bot's wait for more messages (settings.coalesceWindowMs), edited from the Start node. */

describe("wait for more messages", () => {
  test("the choices keep the bot's own value when it is not a standard one, in order", () => {
    expect(waitChoices(1500)).toBe(WAIT_CHOICES);
    expect(waitChoices(750).map((c) => c.ms)).toEqual([0, 300, 500, 750, 1000, 1500, 2000, 3000]);
    expect(waitChoices(750).find((c) => c.ms === 750)?.label).toBe("0.75 seconds");
  });

  test("choosing a wait changes only the manifest setting, and autosave sees it", () => {
    const store = createCanvasStore();
    const { manifest, main } = seededDraft();
    store.getState().load({
      botId: "bot_x",
      manifest: { rev: 1, doc: { ...manifest, settings: { ...manifest.settings, coalesceWindowMs: 1500 } } },
      workflows: [{ rev: 1, doc: main }],
    });
    store.getState().updateManifest((m) => ({ ...m, settings: { ...m.settings, coalesceWindowMs: 300 } }));
    const after = store.getState().manifest;
    expect(after?.doc.settings.coalesceWindowMs).toBe(300);
    expect(after?.doc.settings.inactivityTimeoutMinutes).toBe(manifest.settings.inactivityTimeoutMinutes);
    expect(after && isDirty(after)).toBe(true);
  });
});
