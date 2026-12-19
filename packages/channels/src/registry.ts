import type { ChannelKind } from "@wakeel/contracts";
import { customDriver } from "./custom";
import { instagramDriver, messengerDriver } from "./messenger";
import { simulatorDriver } from "./simulator";
import type { ChannelDriver } from "./types";
import { webChatDriver } from "./web-chat";
import { whatsappDriver } from "./whatsapp";

const DRIVERS: Partial<Record<ChannelKind, ChannelDriver>> = {
  whatsapp: whatsappDriver,
  messenger: messengerDriver,
  instagram: instagramDriver,
  web_chat: webChatDriver,
  simulator: simulatorDriver,
  custom: customDriver,
};

/** The driver for a kind, or `undefined` for a kind that is declared but not built yet (Telegram, email). */
export const driverFor = (kind: ChannelKind): ChannelDriver | undefined => DRIVERS[kind];

export const AVAILABLE_KINDS = Object.keys(DRIVERS) as ChannelKind[];
