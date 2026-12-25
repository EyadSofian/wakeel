/**
 * Agency workspace (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue, and loaded with the agency page only (`routes/agency/copy.ts`). Arabic is Modern Standard Arabic.
 */
export const agencyEn = {
  "agency.title": "Agency",
  "agency.loading": "Loading the agency",
  "agency.cancel": "Cancel",

  // Opening an agency.
  "agency.open.description":
    "Build and run AI agents for your clients: one workspace per client, your team given access to the ones they work on.",
  "agency.open.name": "Agency name",
  "agency.open.submit": "Open your agency",
  "agency.plan.title": "The Agency plan includes an agency",
  "agency.plan.detail": "Move this workspace to the Agency plan to create client workspaces and manage them from here.",

  // Dashboard header and figures.
  "agency.youAre.owner": "You are owner of this agency.",
  "agency.youAre.admin": "You are admin of this agency.",
  "agency.youAre.developer": "You are developer of this agency.",
  "agency.youAre.billing": "You are billing of this agency.",
  "agency.youAre.support": "You are support of this agency.",
  "agency.stat.clients": "Client workspaces",
  "agency.stat.noCap": "No cap on this plan",
  "agency.stat.left": "{left} of {cap} left",
  "agency.stat.active": "Active clients",
  "agency.stat.suspended": "{count, plural, other {# suspended}}",
  "agency.stat.team": "Team members",
  "agency.tab.clients": "Clients",
  "agency.tab.team": "Team",

  // Clients.
  "agency.clients.new": "New client",
  "agency.clients.empty.title": "No clients yet",
  "agency.clients.empty.detail": "Each client gets its own workspace, with its own agents, knowledge and members.",
  "agency.col.client": "Client",
  "agency.col.workspace": "Workspace",
  "agency.col.status": "Status",
  "agency.col.actions": "Actions",
  "agency.status.active": "Active",
  "agency.status.suspended": "Suspended",
  "agency.clients.open": "Open",
  "agency.clients.suspend": "Suspend",
  "agency.clients.reactivate": "Reactivate",
  "agency.newClient.submit": "Create client workspace",
  "agency.newClient.name": "Client name",
  "agency.newClient.slug": "Workspace address",
  "agency.newClient.slug.help": "Lower-case letters, digits and hyphens.",

  // Team.
  "agency.team.add": "Add team member",
  "agency.col.person": "Person",
  "agency.col.role": "Role",
  "agency.team.allClients": "All clients",
  "agency.team.noneYet": "None yet",
  "agency.team.clientsOf": "Clients {name} can open",
  "agency.team.removeAccessOf": "Remove {name}'s access to {client}",
  "agency.team.giveAccess": "Give access",
  "agency.team.remove": "Remove",
  "agency.addMember.description": "They need a Wakeelk account. They reach no client until you give them access.",
  "agency.addMember.submit": "Add to the agency",
  "agency.addMember.email": "Email",
  "agency.addMember.role.admin": "Admin: manages clients and the team",
  "agency.addMember.role.developer": "Developer: builds in the clients given",
  "agency.addMember.role.support": "Support: helps in the clients given",
  "agency.addMember.role.billing": "Billing: manages client billing",

  // Roles.
  "agency.role.owner": "Owner",
  "agency.role.admin": "Admin",
  "agency.role.developer": "Developer",
  "agency.role.billing": "Billing",
  "agency.role.support": "Support",
  "agency.access.admin": "Admin",
  "agency.access.builder": "Builder",
  "agency.access.viewer": "Viewer",

  // Access to a client.
  "agency.revoke.title": "Remove access to a client",
  "agency.revoke.confirm": "Remove access",
  "agency.revoke.working": "Removing…",
  "agency.revoke.body":
    "{member} can no longer open {client}. They stay on your team, and you can give access again at any time.",
  "agency.grant.title": "Give access to a client",
  "agency.grant.client": "Client",
  "agency.grant.role": "Role in the client's workspace",
} as const;
