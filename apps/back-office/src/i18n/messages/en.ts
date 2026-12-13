/**
 * Every string the Back Office shows, in English. Sentence case, one verb per action, and an error
 * says what happened and how to fix it (CLAUDE.md §6).
 *
 * `ar.ts` has the same keys; a test proves it, so a new string cannot ship in one language only.
 */
export const en = {
  // Shell
  "app.name": "Back office",
  "app.signedInAs": "Signed in as {email}",
  "app.role": "Role: {role}",
  "app.openStudio": "Open Studio",
  "app.themeLight": "Switch to the light theme",
  "app.themeDark": "Switch to the dark theme",
  "app.theme": "Theme",
  "app.language": "Language",
  "app.controls": "Theme, language and account",
  "app.menu": "Account",
  "app.security": "Account security",
  "app.light": "Light",
  "app.dark": "Dark",
  "app.signOut": "Sign out",
  "rail.expand": "Expand the sidebar",
  "rail.collapse": "Collapse the sidebar",

  // Navigation
  "nav.overview": "Overview",
  "nav.users": "Users",
  "nav.workspaces": "Workspaces",
  "nav.trials": "Trials",
  "nav.plans": "Plans and pricing",
  "nav.subscriptions": "Subscriptions",
  "nav.integrations": "Integrations",
  "nav.admins": "Admins and roles",
  "nav.audit": "Audit log",
  "nav.settings": "Settings",
  "nav.groupPlatform": "Platform",
  "nav.groupBusiness": "Business",
  "nav.groupSystem": "System",
  "nav.noPermission": "Your role does not include this",

  // Shared states
  "state.loading": "Loading…",
  "state.empty": "Nothing to show yet",
  "state.errorTitle": "That did not load",
  "state.retry": "Try again",
  "state.search": "Search",
  "state.searchPlaceholder": "Search by name or email",
  "state.searchWorkspaces": "Search by name or slug",
  "state.clear": "Clear",
  "state.next": "Next",
  "state.previous": "Previous",
  "state.page": "Page {page}",
  "state.noResults": "Nothing matches “{term}”",
  "state.cancel": "Cancel",
  "state.close": "Close",

  // Access
  "access.deniedTitle": "You do not have access to the back office",
  "access.deniedBody": "This area is for platform administrators. If you need access, ask one to grant it.",
  "access.mfaTitle": "Turn on two-factor authentication",
  "access.mfaBody":
    "Administration requires two-factor authentication. Turn it on in your account settings, then come back.",
  "access.mfaAction": "Open account settings",
  "access.signInTitle": "Sign in to continue",
  "access.signInAction": "Go to sign in",

  // Overview
  "overview.title": "Overview",
  "overview.subtitle": "The platform right now",
  "overview.users": "Accounts",
  "overview.verifiedUsers": "Confirmed addresses",
  "overview.workspaces": "Workspaces",
  "overview.activeTrials": "Trials running",
  "overview.admins": "Administrators",
  "overview.greeting.morning": "Good morning, {name}",
  "overview.greeting.afternoon": "Good afternoon, {name}",
  "overview.greeting.evening": "Good evening, {name}",
  "overview.greetingPlain.morning": "Good morning",
  "overview.greetingPlain.afternoon": "Good afternoon",
  "overview.greetingPlain.evening": "Good evening",
  "overview.signups": "Sign-ups",
  "overview.newWorkspaces": "New workspaces",
  "overview.signupsChart": "Sign-ups per day, last 7 days",
  "overview.weekTotals": "{signups} sign-ups · {workspaces} new workspaces this week",
  "overview.noSignups": "No sign-ups in the last 7 days",
  "overview.byPlan": "Workspaces by plan",
  "overview.planShare": "{count} · {percent}%",
  "overview.latestAudit": "Latest administrative actions",
  "overview.openAudit": "Open the audit log",
  "overview.countsOnly": "Counts only. No customer content is read to produce this page.",

  // Users
  "users.title": "Users",
  "users.subtitle": "Every account on the platform",
  "users.email": "Email",
  "users.name": "Name",
  "users.verified": "Confirmed",
  "users.twoFactor": "Two-factor",
  "users.workspaces": "Workspaces",
  "users.created": "Joined",
  "users.yes": "Yes",
  "users.no": "No",

  // Workspaces
  "workspaces.title": "Workspaces",
  "workspaces.subtitle": "Every workspace, with its plan and trial",
  "workspaces.name": "Name",
  "workspaces.slug": "Slug",
  "workspaces.plan": "Plan",
  "workspaces.members": "Members",
  "workspaces.trial": "Trial",
  "workspaces.created": "Created",
  "workspaces.noTrial": "None",
  "workspaces.open": "Open",

  // One workspace
  "workspace.title": "Workspace",
  "workspace.back": "All workspaces",
  "workspace.entitlement": "Entitled to",
  "workspace.entitlementSource": "Because of",
  "workspace.source.grant": "An administrator's grant",
  "workspace.source.trial": "A running trial",
  "workspace.source.plan": "Its stored plan",
  "workspace.source.none": "Nothing — the free plan",
  "workspace.trialEnds": "Trial ends {when}",
  "workspace.trialStatus": "Trial status",
  "workspace.trialExtended": "Extended {count} times, by {hours} hours in total",

  // Trials
  "trial.activate": "Start a trial",
  "trial.activateTitle": "Start a 48-hour trial",
  "trial.activateBody": "The trial runs for 48 hours from now and gives this workspace the plan you choose.",
  "trial.plan": "Plan",
  "trial.extend": "Extend",
  "trial.extendTitle": "Extend this trial",
  "trial.extendBody": "Adds time to the current end. A trial may be extended three times, by 14 days in total.",
  "trial.hours": "Hours to add",
  "trial.terminate": "End now",
  "trial.terminateTitle": "End this trial now",
  "trial.terminateBody":
    "The workspace loses the trial's capability immediately. Nothing is deleted and the members keep their access.",
  "trial.reason": "Reason",
  "trial.reasonHelp": "Recorded in the audit log. At least 8 characters.",
  "trial.status.active": "Running",
  "trial.status.expired": "Ended",
  "trial.status.terminated": "Ended early",
  "trial.status.converted": "Converted",

  // Subscriptions and grants
  "subs.title": "Subscriptions",
  "subs.subtitle": "What each workspace is entitled to, and why",
  "subs.notBilling":
    "Wakeelk does not take payments yet. Everything here is a trial or an administrator's grant, and no grant is a payment.",
  "subs.grants": "Grants",
  "subs.grant": "Grant a plan",
  "subs.grantTitle": "Grant a plan without a payment",
  "subs.grantBody":
    "Gives this workspace a plan with no payment attached — a pilot, goodwill, or a deal invoiced elsewhere. It is recorded as a grant, never as a payment.",
  "subs.grantReason": "Why",
  "subs.grantReasonHelp": "Required, and recorded in the audit log. At least 8 characters.",
  "subs.grantExpires": "Ends on",
  "subs.grantExpiresHelp": "Leave empty for no end date.",
  "subs.openEndedWarning": "This grant has no end date. It stays until someone revokes it.",
  "subs.revoke": "Revoke",
  "subs.revokeTitle": "Revoke this grant",
  "subs.revokeBody": "The workspace loses the plan this grant gave it. The grant is kept in the record.",
  "subs.granted": "Granted",
  "subs.expires": "Ends",
  "subs.revoked": "Revoked",
  "subs.never": "No end date",
  "subs.by": "By",

  // Admins and roles
  "admins.title": "Admins and roles",
  "admins.subtitle": "Who can act on the platform, and what their role allows",
  "admins.showRevoked": "Include revoked",
  "admins.grant": "Grant access",
  "admins.grantTitle": "Grant administrative access",
  "admins.grantBody": "The person needs a confirmed email address, and must turn on two-factor before they can act.",
  "admins.userId": "User id",
  "admins.roleLabel": "Role",
  "admins.note": "Note",
  "admins.revoke": "Revoke",
  "admins.revokeTitle": "Revoke administrative access",
  "admins.revokeBody": "They keep their account and their workspaces, and lose the back office.",
  "admins.cannotSelf": "You cannot change your own access",
  "admins.mfaMissing": "Two-factor is off, so this administrator cannot act yet",
  "admins.roles": "Roles",
  "admins.permissions": "Permissions",
  "admins.builtin": "Built in",
  "admins.builtinHelp": "Built-in roles cannot be edited.",

  // Audit
  "audit.title": "Audit log",
  "audit.subtitle": "Every administrative change, newest first",
  "audit.when": "When",
  "audit.who": "Who",
  "audit.action": "Action",
  "audit.permission": "By permission",
  "audit.target": "Target",
  "audit.workspace": "Workspace",
  "audit.appendOnly": "Append only. Nothing here can be edited or removed.",

  // Plans
  "plans.title": "Plans and pricing",
  "plans.subtitle": "The catalogue the public pricing page reads",
  "plans.notBuilt": "The plan catalogue is not built yet",
  "plans.notBuiltBody":
    "Migration 0025 holds the tables and ADR-078 §6 has the design. The screens arrive with the catalogue API.",

  // Integrations
  "integrations.title": "Integrations",
  "integrations.notBuilt": "The integrations registry is not built yet",
  "integrations.notBuiltBody": "The public site lists the supported integrations today. A platform registry follows.",

  // Settings
  "settings.title": "Settings",
  "settings.notBuilt": "Platform settings are not editable yet",
  "settings.notBuiltBody":
    "The platform_settings table exists and the trial duration already reads from configuration. The screen follows.",
} as const;

export type MessageKey = keyof typeof en;
