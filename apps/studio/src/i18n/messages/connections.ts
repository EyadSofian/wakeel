/**
 * Connections list and detail (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const connectionsEn = {
  // List.
  "connections.channels.title": "Answer on a channel",
  "connections.channels.subtitle":
    "Connect this agent to where your customers write. Every conversation lands in your inbox.",
  "connections.developers.title": "Developer connections",
  "connections.developers.subtitle":
    "Systems that send messages to this agent and receive its replies by webhook, through the Bridge API.",
  "connections.title": "Integrations",
  "connections.description": "Where this agent answers customers, and the systems connected to it.",
  "connections.new": "New connection",
  "connections.empty.title": "No connections yet",
  "connections.empty.detail":
    "Create one for each bridge, such as your Chatwoot adapter, to give it a key and a webhook.",
  "connections.table": "Connections",
  "connections.col.name": "Name",
  "connections.col.runs": "Runs",
  "connections.col.webhook": "Webhook",
  "connections.col.status": "Status",
  "connections.col.lastDelivery": "Last delivery",
  "connections.none": "None",
  "connections.noneYet": "None yet",

  // New connection dialog.
  "connections.create.title": "New connection",
  "connections.create.submit": "Create connection",
  "connections.create.secretTitle": "Copy the signing secret",
  "connections.cancel": "Cancel",
  "connections.field.name": "Name",
  "connections.field.name.help": "The bridge it is for, for example Chatwoot.",
  "connections.field.runs": "Runs",
  "connections.field.runs.help": "Which version of the bot answers this connection's messages.",
  "connections.field.webhook": "Webhook URL",
  "connections.field.webhook.help":
    "Where the bot's replies and events are sent. Optional: without one, poll or wait for replies.",
  "connections.field.webhook.helpEdit": "Leave empty to stop sending webhooks.",

  // What a connection runs, and statuses.
  "connections.target.production": "Published version",
  "connections.target.draft": "Draft",
  "connections.status.active": "Active",
  "connections.status.paused": "Paused",
  "connections.status.disabled": "Turned off",
  "connections.delivery.delivered": "Delivered",
  "connections.delivery.pending": "Waiting",
  "connections.delivery.failed": "Retrying",
  "connections.delivery.dead": "Failed",

  // Events a webhook can receive.
  "connections.event.messageCreated": "Messages",
  "connections.event.messageCreated.help": "Every message the bot sends.",
  "connections.event.typing": "Typing",
  "connections.event.typing.help": "When the bot starts and stops working on a reply. Not retried.",
  "connections.event.handoffRequested": "Handoff requests",
  "connections.event.handoffRequested.help": "When the bot hands the conversation to a person.",
  "connections.event.conversationEnded": "Conversation ended",
  "connections.event.conversationEnded.help": "When a conversation ends, and why.",
  "connections.event.turnCompleted": "Turn finished",
  "connections.event.turnCompleted.help": "When the bot has finished answering a message.",
  "connections.event.error": "Errors",
  "connections.event.error.help": "When a turn fails.",
  "connections.events": "Events",

  // Delivery problems. Webhook codes match errors.ts; the egress codes are worded for a webhook.
  "connections.error.webhookRejected.title": "The webhook endpoint did not accept the event",
  "connections.error.webhookRejected.fix":
    "Make the endpoint answer with a 2xx status within 10 seconds. The response status is shown with the attempt.",
  "connections.error.webhookRedirected.title": "The webhook endpoint answered with a redirect",
  "connections.error.webhookRedirected.fix":
    "Webhooks do not follow redirects. Set the connection's webhook URL to the final address.",
  "connections.error.webhookSecretMissing.title": "This connection has no signing secret",
  "connections.error.webhookSecretMissing.fix": "Generate a signing secret for the connection, then replay the event.",
  "connections.error.webhookStale.title": "A typing event was dropped because it was too old to send",
  "connections.error.webhookStale.fix": "Nothing to do. Typing events are best-effort.",
  "connections.error.fetchBlocked.title": "The webhook address points to a private or internal network",
  "connections.error.fetchBlocked.fix": "Use a public https address for the webhook.",
  "connections.error.fetchFailed.title": "The webhook endpoint could not be reached",
  "connections.error.fetchFailed.fix": "Check the address and that the receiving service is up.",
  "connections.error.rateLimited.title": "Too many webhooks were sent at once",
  "connections.error.rateLimited.fix": "Nothing to do: the event is sent again on the retry schedule.",
  "connections.error.connectionDisabled.title": "This connection is turned off after repeated delivery failures",
  "connections.error.connectionDisabled.fix": "Fix the receiving endpoint, then turn the connection back on.",

  // Shared pieces.
  "connections.shownOnce.description":
    "This is the only time it is shown. Store it somewhere safe; if it is lost, make a new one.",
  "connections.copy": "Copy",
  "connections.copied": "Copied",
  "connections.copyLabel": "Copy {label}",
  "connections.done": "Done",

  // Detail header.
  "connections.all": "All connections",
  "connections.detail.fallbackTitle": "Connection",
  "connections.detail.runs.production": "Runs the published version of this bot.",
  "connections.detail.runs.draft": "Runs the draft of this bot.",
  "connections.detail.nav": "Connection",
  "connections.tab.setup": "Setup",
  "connections.tab.deliveries": "Deliveries",
  "connections.tab.test": "Test",
  "connections.paused.title": "This connection is paused",
  "connections.paused.body": "Messages are still accepted, but no webhooks are sent until you resume it.",
  "connections.pause": "Pause",
  "connections.resume": "Resume",
  "connections.disabled.fallbackTitle": "This connection is turned off",
  "connections.disabled.count":
    "{count, plural, one {# event in a row could not be delivered.} other {# events in a row could not be delivered.}}",
  "connections.turnBackOn": "Turn back on",

  // Setup: settings.
  "connections.settings.title": "Connection",
  "connections.settings.description": "What this bridge runs and where its webhooks go.",
  "connections.save": "Save changes",

  // Setup: keys.
  "connections.keys.title": "Keys",
  "connections.keys.description":
    "The bridge sends one of these as a bearer token. Each key works only for this connection.",
  "connections.keys.new": "New key",
  "connections.keys.empty.title": "No keys yet",
  "connections.keys.empty.detail": "Create a key for the bridge to call this bot with.",
  "connections.keys.col.key": "Key",
  "connections.keys.col.lastUsed": "Last used",
  "connections.keys.col.created": "Created",
  "connections.col.actions": "Actions",
  "connections.keys.never": "Never",
  "connections.keys.revoke": "Revoke",
  "connections.keys.copyTitle": "Copy the key",
  "connections.keys.bridgeKey": "Bridge key",
  "connections.keys.create": "Create key",
  "connections.keys.name.help": "Where it is used, for example the production adapter.",
  "connections.keys.revoke.title": 'Revoke key "{name}"?',
  "connections.keys.revoke.description": "The bridge using it stops working at once. This cannot be undone.",
  "connections.keys.revoke.confirm": "Revoke key",
  "connections.keys.revoke.sr": "Confirm revoking",

  // Setup: signing secret.
  "connections.secret.title": "Signing secret",
  "connections.secret.description": "Every webhook is signed with it. Check the signature before trusting a webhook.",
  "connections.secret.finish": "Finish rotation",
  "connections.secret.rotate": "Rotate",
  "connections.secret.current": "Current",
  "connections.secret.previous": "Previous, still sent until you finish the rotation",
  "connections.secret.rotating":
    "Both secrets sign every webhook. Update your receiver to the new one, then finish the rotation.",
  "connections.secret.copyNew": "Copy the new signing secret",

  // Setup: examples.
  "connections.examples.title": "Examples",
  "connections.examples.description": "Send a message and get the reply in one call, then check webhook signatures.",
  "connections.examples.signatureTabs": "Signature check",
  "connections.examples.signatureIn": "Signature check in {language}",

  // Deliveries.
  "connections.deliveries.title": "Deliveries",
  "connections.deliveries.description":
    "Each event sent to the webhook, with its latest attempt. Failed events can be sent again.",
  "connections.deliveries.filter": "Show",
  "connections.deliveries.filter.all": "All",
  "connections.deliveries.filter.dead": "Failed",
  "connections.deliveries.empty.dead.title": "No failed events",
  "connections.deliveries.empty.dead.detail": "Events that could not be delivered after every retry appear here.",
  "connections.deliveries.empty.all.title": "Nothing sent yet",
  "connections.deliveries.empty.all.detail": "Events appear here once the bot replies on this connection.",
  "connections.deliveries.col.event": "Event",
  "connections.deliveries.col.conversation": "Conversation",
  "connections.deliveries.col.attempts": "Attempts",
  "connections.deliveries.col.response": "Response",
  "connections.deliveries.col.problem": "Problem",
  "connections.deliveries.test": "Test",
  "connections.deliveries.next": "Next {when}",
  "connections.deliveries.sendAgain": "Send again",

  // Test.
  "connections.test.title": "Test event",
  "connections.test.description":
    "Sends a signed test event to the webhook and shows what it answered. Nothing is stored.",
  "connections.test.send": "Send test event",
  "connections.test.needsWebhook": "Add a webhook URL on the Setup tab to send a test event.",
  "connections.test.accepted.title": "The webhook accepted the test event",
  "connections.test.accepted.body": "It answered {status} in {ms} ms.",
  "connections.test.failed.title": "The test event was not delivered",
  "connections.test.answered": "It answered {status}.",
  "connections.message.title": "Message as a user",
  "connections.message.description":
    "Sends a message through this connection as a test user and shows the bot's reply. Not counted as live traffic.",
  "connections.message.field": "Message",
  "connections.message.send": "Send",
  "connections.message.replies": "Replies",
  "connections.message.noReply": "The bot did not reply.",
  "connections.message.noReplyHandedOff": "The bot did not reply: the conversation is with a person.",
} as const;
