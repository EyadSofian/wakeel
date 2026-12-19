import type { ChannelDriver } from "./types";

/**
 * The simulator: staff type as a customer to try an agent or a routing rule (ADR-114 §1). It has no
 * provider, so a reply is delivered the moment it is stored. Never metered, never leaves the platform.
 */
export const simulatorDriver: ChannelDriver = {
  kind: "simulator",
  verify: () => ({ ok: true }),
  parse: () => ({ messages: [], statuses: [], readWatermarks: [], echoes: [] }),
  async send(cmd) {
    return { outcome: "sent", providerMessageId: cmd.messageId };
  },
};
