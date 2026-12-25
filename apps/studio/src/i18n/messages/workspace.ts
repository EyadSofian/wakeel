/**
 * Workspace settings: members, API keys, models, sidebar (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const workspaceEn = {
  "workspace.state.openHome": "Open home",
  "workspace.state.reload": "Reload page",
  // Settings frame and tabs.
  "workspace.settings.title": "Settings",
  "workspace.settings.description":
    "The workspace's name, who can work in it, the keys that call its API, and the models its bots use.",
  "workspace.settings.tab.general": "General",
  "workspace.settings.tab.members": "Members",
  "workspace.settings.tab.apiKeys": "API keys",
  "workspace.settings.tab.models": "Models",

  // Shared words.
  "workspace.cancel": "Cancel",
  "workspace.done": "Done",
  "workspace.revoke": "Revoke",
  "workspace.col.name": "Name",
  "workspace.col.email": "Email",
  "workspace.col.role": "Role",
  "workspace.col.actions": "Actions",

  // Roles.
  "workspace.role.owner": "Owner",
  "workspace.role.admin": "Admin",
  "workspace.role.builder": "Builder",
  "workspace.role.agent": "Agent",
  "workspace.role.viewer": "Viewer",

  // General.
  "workspace.general.saving": "Saving…",
  "workspace.general.saved": "Saved",
  "workspace.general.autosave": "Changes save when you leave a field.",
  "workspace.general.readOnly": "Only owners and admins can change these.",

  // Members.
  "workspace.access.all": "Studio and Desk",
  "workspace.access.studio": "Studio only",
  "workspace.access.desk": "Desk only",
  "workspace.members.col.access": "Can open",
  "workspace.members.accessOf": "What {name} can open",
  "workspace.members.accessHelp":
    "Studio is where agents are built. Desk is the inbox, tickets, contacts, deals and tasks.",
  "workspace.members.invite": "Invite member",
  "workspace.members.col.joined": "Joined",
  "workspace.members.col.expires": "Expires",
  "workspace.members.roleOf": "Role of {name}",
  "workspace.members.remove": "Remove",
  "workspace.members.pending": "Pending invitations",
  "workspace.members.noPending": "No invitations are waiting.",
  "workspace.members.share.title": "Share the invitation link",
  "workspace.members.share.description":
    "No email is sent yet. The link works once, for this address, and expires in 7 days.",
  "workspace.members.share.link": "Invitation link",
  "workspace.members.roleHelp":
    "Admins manage members, keys and settings. Builders build and publish agents. Agents answer customers. Viewers only read.",
  "workspace.members.remove.title": "Remove {name} from {workspace}?",
  "workspace.members.remove.description":
    "They lose access to every bot in this workspace at once. You can invite them again later.",
  "workspace.members.remove.confirm": "Remove member",
  "workspace.members.remove.sr": "Confirm removal",

  // API keys.
  "workspace.keys.new": "New API key",
  "workspace.keys.forbidden.title": "Only owners and admins manage API keys",
  "workspace.keys.forbidden.detail": "Ask one of them to create a key for you.",
  "workspace.keys.empty.title": "No API keys yet",
  "workspace.keys.empty.detail": "Keys let scripts and CI call this workspace's API.",
  "workspace.keys.col.key": "Key",
  "workspace.keys.col.access": "Access",
  "workspace.keys.col.lastUsed": "Last used",
  "workspace.keys.col.created": "Created",
  "workspace.keys.never": "Never",
  "workspace.keys.revoked": "Revoked",
  "workspace.keys.access.read": "Read only",
  "workspace.keys.access.readHelp": "Read bots, conversations, usage and the audit log.",
  "workspace.keys.access.build": "Build and publish",
  "workspace.keys.access.buildHelp":
    "Everything in read only, plus create, change and publish bots, manage connections and run evals.",
  "workspace.keys.copy.title": "Copy your key",
  "workspace.keys.copy.description":
    "This is the only time it is shown. Store it somewhere safe; if it is lost, revoke it and create another.",
  "workspace.keys.copy.action": "Copy key",
  "workspace.keys.field.key": "API key",
  "workspace.keys.create": "Create key",
  "workspace.keys.nameHelp": "Where it is used, for example GitHub Actions.",
  "workspace.keys.revoke.title": 'Revoke key "{name}"?',
  "workspace.keys.revoke.description": "Anything using it stops working at once. This cannot be undone.",
  "workspace.keys.revoke.confirm": "Revoke key",
  "workspace.keys.revoke.sr": "Confirm revoking",

  // Models.
  "workspace.models.description":
    "Wakeelk provides every model and pays the provider. There are no keys to add: your plan decides which models your agents can use. Knowledge search is included on every plan.",
  "workspace.models.empty.title": "No models are listed yet",
  "workspace.models.empty.detail": "This usually clears in a few minutes. Contact support if it does not.",
  "workspace.models.col.model": "Model",
  "workspace.models.col.provider": "Provider",
  "workspace.models.col.context": "Context",
  "workspace.models.col.includedOn": "Included on",
  "workspace.models.col.status": "Status",
  "workspace.models.tokens": "{size} tokens",
  "workspace.models.included": "Included",
  "workspace.models.unavailable": "Not available right now",
  "workspace.models.needs": "Needs the {plan}",
  "workspace.models.reason.agencyPlan": "Agency plan",
  "workspace.models.reason.businessPlan": "Business plan",
  "workspace.models.reason.unavailable": "not available right now",
  "workspace.models.tier.standard": "Every plan",
  "workspace.models.tier.advanced": "Business and Agency",
  "workspace.models.tier.premium": "Agency",
  "workspace.models.provider.openaiCompatible": "OpenAI-compatible server",
  "workspace.models.provider.tei": "Rerank server",
  "workspace.models.defaults.title": "Defaults",
  "workspace.models.defaults.description":
    "The models your agents use unless they choose one. Models outside your plan are listed but cannot be chosen.",
  "workspace.models.default": "Default model",
  "workspace.models.defaultHelp": "New agents write their replies with this model.",
  "workspace.models.utility": "Utility model",
  "workspace.models.utilityHelp": "Used for handoff summaries and conversation summaries.",
  "workspace.models.rerank": "Rerank model",
  "workspace.models.rerankHelp": "Ranks knowledge passages after hybrid search.",
  "workspace.models.none": "None",
  "workspace.models.save": "Save defaults",
  "workspace.models.choose": "Choose a model",

  // Sidebar and frame.
  // ADR-135: the names of the workspace's two sides. Change them here and in ar/workspace.ts only.
  "workspace.side.build": "Studio",
  "workspace.side.serve": "Desk",
  "workspace.side.label": "Switch between Studio and Desk",
  "workspace.side.waiting":
    "{count, plural, one {# conversation nobody has taken} other {# conversations nobody has taken}}",
  "workspace.nav.label": "Studio",
  "workspace.nav.switch": "Switch workspace",
  "workspace.nav.plan": "{plan} plan",
  "workspace.nav.agents": "Agents",
  "workspace.nav.allAgents": "All agents",
  "workspace.nav.build": "Build",
  "workspace.nav.goLive": "Go live",
  "workspace.nav.watch": "Watch",
  "workspace.nav.sales": "Sales",
  "workspace.nav.agentFallback": "Agent",
  "workspace.nav.workspace": "Workspace",
  "workspace.nav.knowledge": "Knowledge",
  "workspace.nav.tables": "Tables",
  "workspace.nav.integrations": "Integrations",
  "workspace.nav.team": "Team",
  "workspace.nav.workspaces": "Workspaces",
  "workspace.frame.loading": "Loading the page",
} as const;
