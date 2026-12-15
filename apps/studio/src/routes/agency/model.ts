// The agency dashboard's query keys and the catalogue keys for roles and access levels.
import type { AgencyRole, ClientAccessRole } from "@wakeel/contracts/browser";
import type { MessageKey } from "../../i18n";

export const agencyKeys = {
  clients: (id: string) => ["agencies", id, "clients"] as const,
  members: (id: string) => ["agencies", id, "members"] as const,
};

export const ROLE_LABEL: Record<AgencyRole, MessageKey> = {
  owner: "agency.role.owner",
  admin: "agency.role.admin",
  developer: "agency.role.developer",
  billing: "agency.role.billing",
  support: "agency.role.support",
};

/** "You are … of this agency.", one sentence per role so each language words it whole. */
export const YOU_ARE: Record<AgencyRole, MessageKey> = {
  owner: "agency.youAre.owner",
  admin: "agency.youAre.admin",
  developer: "agency.youAre.developer",
  billing: "agency.youAre.billing",
  support: "agency.youAre.support",
};

export const ACCESS_LABEL: Record<ClientAccessRole, MessageKey> = {
  admin: "agency.access.admin",
  builder: "agency.access.builder",
  viewer: "agency.access.viewer",
};
