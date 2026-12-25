import { z } from "zod";

/**
 * Every error the platform can show. `title` says what happened; `fix` says what to do.
 * Both are user-facing sentences in sentence case, shown as written in the Studio and the API.
 * `{placeholders}` are filled by the caller.
 */
export const ERRORS = {
  // Request and auth
  validation_failed: {
    status: 400,
    title: "Some fields are not valid",
    fix: "Correct the highlighted fields and try again.",
  },
  unauthenticated: { status: 401, title: "You are not signed in", fix: "Sign in, or send a valid API key." },
  invalid_credentials: {
    status: 401,
    title: "The email or password is not correct",
    fix: "Check both and try again.",
  },
  email_taken: {
    status: 409,
    title: "An account with this email already exists",
    fix: "Sign in instead, or use a different email.",
  },
  reset_link_invalid: {
    status: 400,
    title: "This password reset link no longer works",
    fix: "Reset links last one hour and can be used once. Request a new one.",
  },
  verification_link_invalid: {
    status: 400,
    title: "This verification link no longer works",
    fix: "Verification links last one hour. Request a new one.",
  },
  email_not_verified: {
    status: 403,
    title: "Confirm your email address first",
    fix: "Open the link we sent when you signed up, or ask for a new one.",
  },
  two_factor_required: {
    status: 401,
    title: "Enter your two-factor code",
    fix: "Open your authenticator app and enter the current code, or use a recovery code.",
  },
  two_factor_failed: {
    status: 401,
    title: "That two-factor code is not correct",
    fix: "Codes change every 30 seconds. Wait for the next one and try again.",
  },
  provider_not_configured: {
    status: 404,
    title: "That sign-in method is not available",
    fix: "Sign in with your email and password, or ask an administrator to set this provider up.",
  },
  provider_sign_in_failed: {
    status: 502,
    title: "That sign-in did not complete",
    fix: "Try again, or sign in with your email and password.",
  },
  email_not_configured: {
    status: 503,
    title: "We cannot send email yet",
    fix: "Email delivery is not configured on this deployment. Ask an administrator to set it up.",
  },
  email_send_failed: {
    status: 502,
    title: "We could not send that email",
    fix: "Try again in a minute. If it keeps failing, ask an administrator to check email delivery.",
  },
  last_owner: {
    status: 409,
    title: "A workspace needs at least one owner",
    fix: "Make another member an owner first.",
  },
  csrf_failed: {
    status: 403,
    title: "This request did not come from the Studio",
    fix: "Reload the page and try again.",
  },
  forbidden: { status: 403, title: "Your role does not allow this", fix: "Ask a workspace admin for access." },
  not_found: { status: 404, title: "We could not find that", fix: "Check the id, or it may have been deleted." },
  revision_conflict: {
    status: 409,
    title: "This was changed elsewhere",
    fix: "Reload to get the latest copy, then reapply your change.",
  },
  // ADR-036: a production connection only runs a published version.
  bot_not_published: {
    status: 409,
    title: "This bot has not been published yet",
    fix: "Publish the bot in the Studio, or use a connection with target draft.",
  },
  idempotency_mismatch: {
    status: 409,
    title: "This idempotency key was used with different content",
    fix: "Use a new key for a new request.",
  },
  rate_limited: { status: 429, title: "Too many requests", fix: "Wait {retryAfter} seconds and try again." },
  quota_exceeded: {
    status: 429,
    title: "The workspace reached its {quota} limit",
    fix: "Raise the cap in usage settings or wait for the next period.",
  },
  plan_limit_reached: {
    status: 403,
    title: "Your plan allows {limit} {resource}",
    fix: "Remove one you no longer need or move to a larger plan. Nothing was charged and nothing was deleted.",
  },
  payload_too_large: { status: 413, title: "That is larger than {limit}", fix: "Send less data in one request." },

  // ADR-039: the upload did not arrive as announced.
  upload_incomplete: {
    status: 409,
    title: "The file has not finished uploading",
    fix: "Upload the file again, then try once it has finished.",
  },

  // Publish and definition
  definition_invalid: {
    status: 422,
    title: "The bot has {count} problems that block publishing",
    fix: "Open the issues panel and resolve each one.",
  },
  resource_in_use: {
    status: 409,
    title: "The published bot still uses this",
    fix: "Remove it from {usages}, publish, then delete it.",
  },

  // Turn engine
  step_limit_exceeded: {
    status: 500,
    title: "The bot ran {limit} steps without finishing",
    fix: "Look for a loop between nodes; add a condition that ends it or a step that waits for the user.",
  },
  node_loop_detected: {
    status: 500,
    title: '"{node}" ran {limit} times in one turn',
    fix: "Add a condition that leaves the loop, or wait for user input inside it.",
  },
  stack_overflow: {
    status: 500,
    title: "Workflows are nested more than {limit} deep",
    fix: "Check for a workflow that calls itself.",
  },
  turn_timeout: {
    status: 504,
    title: "The bot took longer than {limit} seconds",
    fix: "Find the slow step in the trace; shorten it or move it to a suspended tool.",
  },
  state_too_large: {
    status: 500,
    title: "Conversation data grew past {limit}",
    fix: "Store ids instead of whole records. Largest variables: {largest}.",
  },
  variable_type_mismatch: {
    status: 500,
    title: '"{variable}" expects {expected} but received {received}',
    fix: "Convert the value, or change the variable type.",
  },
  variable_not_found: {
    status: 500,
    title: '"{name}" is not a variable in this scope',
    fix: "Create the variable or correct the name.",
  },
  expression_error: {
    status: 500,
    title: "An expression failed: {message}",
    fix: "Fix the expression `{expression}`.",
  },
  template_error: {
    status: 500,
    title: "A message template could not be filled in",
    fix: "Check `{expression}` in the highlighted field.",
  },
  message_invalid: {
    status: 500,
    title: "The message could not be sent because {reason}",
    fix: "Fix the highlighted field on the card.",
  },
  no_route: { status: 500, title: '"{node}" has nowhere to go next', fix: "Connect its output to another node." },
  workflow_input_missing: {
    status: 500,
    title: '"{workflow}" needs a value for "{input}"',
    fix: "Set it on the card that calls the workflow.",
  },

  // Code
  code_error: {
    status: 500,
    title: "Your code threw: {message}",
    fix: "See line {line}. The trace shows the variables at that point.",
  },
  code_timeout: {
    status: 504,
    title: "Your code ran longer than {limit} ms",
    fix: "Remove long loops, or raise the card's time limit (maximum 60 s).",
  },
  code_memory_exceeded: {
    status: 500,
    title: "Your code used more than {limit} MB",
    fix: "Process less data at once.",
  },
  code_syntax_error: { status: 422, title: "Your code has a syntax error: {message}", fix: "See line {line}." },
  fetch_blocked: {
    status: 403,
    title: "Requests to {host} are not allowed",
    fix: "Private and internal addresses cannot be called from bot code.",
  },
  fetch_failed: {
    status: 502,
    title: "The request to {host} failed: {message}",
    fix: "Check the address and that the service is reachable.",
  },

  // Autonomous node
  autonomy_loop_exceeded: {
    status: 500,
    title: '"{node}" did not finish within {limit} attempts',
    fix: "Simplify the instructions, or raise the limit. The trace shows what it tried each time.",
  },
  autonomy_protocol_error: {
    status: 502,
    title: "The model's reply was not in the expected format",
    fix: "Use a model marked as supported for autonomous nodes.",
  },
  autonomy_exit_invalid: {
    status: 500,
    title: 'The model chose "{exit}" with data that does not match its schema',
    fix: "Loosen the exit's schema or describe the fields more clearly.",
  },
  tool_input_invalid: {
    status: 500,
    title: '"{tool}" was called with invalid input: {message}',
    fix: "Describe the tool's inputs more precisely.",
  },
  tool_failed: {
    status: 500,
    title: '"{tool}" failed: {message}',
    fix: "Open the tool call in the trace to see its input.",
  },
  write_not_allowed: {
    status: 500,
    title: 'The node tried to change "{variable}" without write access',
    fix: "Grant write access on the node, or remove the instruction that sets it.",
  },

  // Models
  model_unavailable: {
    status: 503,
    title: "{model} did not respond",
    fix: "Try again; if it continues, switch models or check the provider status.",
  },
  model_auth_failed: {
    status: 502,
    title: "The key for {provider} was rejected",
    fix: "Update the key in workspace settings.",
  },
  model_context_exceeded: {
    status: 500,
    title: "The conversation no longer fits in {model}'s context",
    fix: "Lower the transcript budget or shorten the instructions.",
  },
  model_key_missing: {
    status: 409,
    title: "No key is set for {provider}",
    fix: "Add a {provider} key in Settings → Models, or choose a model from a provider that has one.",
  },
  // ADR-088: a model the platform sells but has no key configured for. The operator's failure.
  model_unavailable_platform: {
    status: 503,
    title: "Models from {provider} are not available right now",
    fix: "Choose a model from another provider, or contact support if this continues.",
  },
  // ADR-088 §3.3: the workspace's plan does not include this model.
  model_not_in_plan: {
    status: 403,
    title: "{model} is not included in your plan",
    fix: "Choose a model your plan includes, or upgrade the plan to use this one.",
  },
  // ADR-040: the OCR tier sends page images; the configured model must read images.
  model_lacks_vision: {
    status: 422,
    title: '"{model}" cannot read images',
    fix: "Choose a model that supports images to read scanned and Arabic PDF pages.",
  },
  model_not_configured: {
    status: 422,
    title: "No model is set for this step",
    fix: "Choose a model for this step in the bot or workspace model settings.",
  },
  ai_extraction_invalid: {
    status: 500,
    title: "The model's answer did not match the extraction schema: {message}",
    fix: "Describe the fields more clearly in the instructions, or make fields the text may not give optional.",
  },

  // Knowledge and tables
  kb_not_ready: { status: 409, title: '"{kb}" is still being indexed', fix: "Wait for indexing to finish." },
  document_parse_failed: {
    status: 422,
    title: 'We could not read "{document}"',
    fix: "If it is a scan, upload a clearer copy; otherwise try exporting it again as PDF.",
  },
  source_fetch_failed: {
    status: 502,
    title: "We could not fetch {url}: {message}",
    fix: "Check that the page is public.",
  },
  replay_input_unavailable: {
    status: 422,
    title: "This turn has no supported recorded input",
    fix: "Choose a turn triggered by a message or a custom event.",
  },
  eval_side_effect_blocked: {
    status: 409,
    title: "Code with external access is blocked in an evaluation",
    fix: "Use a test workflow that does not execute a Code card or code tool.",
  },
  eval_turn_failed: {
    status: 422,
    title: "The evaluated turn did not complete",
    fix: "Inspect the linked turn and correct the bot before running the suite again.",
  },
  eval_publish_blocked: {
    status: 409,
    title: "This draft has unsuccessful evaluations",
    fix: "Review the results and rerun the failing suites before publishing.",
  },
  eval_assertion_unavailable: {
    status: 422,
    title: "The assertion could not be evaluated",
    fix: "Check the assertion, trace evidence, and utility model settings.",
  },
  replay_side_effect_blocked: {
    status: 403,
    title: "Replay stopped before running code with possible side effects",
    fix: "Review the code and explicitly confirm side effects before replaying.",
  },
  table_write_disabled: {
    status: 403,
    title: "This run cannot change table rows",
    fix: "Use Studio to edit the table or run the published bot.",
  },
  table_replay_conflict: {
    status: 409,
    title: "The table operation changed after the turn resumed",
    fix: "Check the existing table rows before starting another turn.",
  },
  table_row_invalid: {
    status: 422,
    title: "Row does not match the table: {message}",
    fix: "Fix the highlighted column.",
  },
  table_limit_reached: {
    status: 409,
    title: '"{table}" reached {limit} rows',
    fix: "Delete rows you no longer need, or raise the limit.",
  },
  unique_violation: {
    status: 409,
    title: "A row with this {column} already exists",
    fix: "Use a different value, or update the existing row.",
  },

  // Bridge
  conversation_ended: { status: 409, title: "This conversation has ended", fix: "Send a new message to start again." },
  not_handed_off: { status: 409, title: "This conversation is not handed off", fix: "Nothing to release." },
  tool_call_not_pending: {
    status: 409,
    title: "This conversation is not waiting for that tool call",
    fix: "Send the toolCallId from the pending call, or check the conversation's status first.",
  },
  delivery_not_replayable: {
    status: 409,
    title: "Only a dead or failed event can be sent again",
    fix: "Wait for the current attempt to finish, then replay it if it failed.",
  },
  webhook_url_blocked: {
    status: 422,
    title: "That webhook address cannot be used",
    fix: "Use a public https address.",
  },
  connection_disabled: {
    status: 409,
    title: "This connection is turned off after repeated delivery failures",
    fix: "Fix the receiving endpoint, then turn the connection back on.",
  },
  // Webhook delivery attempts (ADR-028). Stored on the attempt and shown in the Deliveries tab.
  webhook_rejected: {
    status: 502,
    title: "The webhook endpoint did not accept the event",
    fix: "Make the endpoint answer with a 2xx status within 10 seconds. The response status is shown with the attempt.",
  },
  webhook_redirected: {
    status: 502,
    title: "The webhook endpoint answered with a redirect",
    fix: "Webhooks do not follow redirects. Set the connection's webhook URL to the final address.",
  },
  webhook_secret_missing: {
    status: 409,
    title: "This connection has no signing secret",
    fix: "Generate a signing secret for the connection, then replay the event.",
  },
  // Agents (ADR-079)
  agent_secret_missing: {
    status: 409,
    title: 'The secret "{key}" is not set',
    fix: "Add it in Variables → Secrets for this agent, then try again.",
  },
  // ADR-107 §2: a tool forwards the end user's credential, and the host app sent none (or it expired).
  agent_credential_missing: {
    status: 409,
    title: "This person is not signed in to the app this tool calls",
    fix: "Ask the person to sign in again in the app, then retry.",
  },
  // ADR-110 §3: a tool's bound field reads a value the conversation's channel did not send.
  agent_bound_field_missing: {
    status: 409,
    title: "This conversation has no {field} from its channel",
    fix: "Check that the channel sends it, for example the adapter's user attributes.",
  },
  agent_code_failed: {
    status: 422,
    title: "The code tool failed: {message}",
    fix: "Open the tool in the agent and fix its code, then test it again.",
  },
  // ADR-109: a remote MCP server, reached through egress, failed or answered outside the protocol.
  agent_mcp_failed: {
    status: 502,
    title: "The MCP server at {host} failed: {message}",
    fix: "Check the server's address and headers in the agent's MCP tool, then load its tools again.",
  },
  agent_not_found: {
    status: 404,
    title: "This bot is not an agent",
    fix: "Open it from the agents list, or create a new agent.",
  },
  // ADR-090: archive first, purge after 30 days.
  agent_archived: {
    status: 409,
    title: "This agent is archived and does not answer",
    fix: "Restore it in Studio under Agents, then Archived, or connect this channel to another agent.",
  },
  agent_not_archived: {
    status: 409,
    title: "Only an archived agent can be deleted",
    fix: "Archive the agent first. It can be restored for 30 days, then it is deleted.",
  },
  architect_failed: {
    status: 502,
    title: "The agent could not be drafted from your description",
    fix: "Try again, or describe the agent in a few more words. Check the model key in Settings → Models if it keeps failing.",
  },
  webhook_stale: {
    status: 410,
    title: "A typing event was dropped because it was too old to send",
    fix: "Nothing to do. Typing events are best-effort.",
  },

  // The Back Office: platform administration, trials and plans (ADR-078).
  //
  // admin_forbidden is deliberately the same answer for "you are not an administrator" and "your
  // role lacks this permission". Distinguishing them would tell any signed-in customer whether a
  // grant exists for them, which is the first thing worth knowing before attacking it.
  admin_forbidden: {
    status: 403,
    title: "You do not have access to this",
    fix: "If you need it, ask a platform administrator to grant it.",
  },
  // Two-factor on an account without a password (Google only): a fresh sign-in stands in for it.
  recent_sign_in_required: {
    status: 403,
    title: "Sign in again to change two-factor",
    fix: "Sign out, continue with Google again, then set up two-factor within ten minutes.",
  },
  admin_mfa_required: {
    status: 403,
    title: "Two-factor authentication is required for administration",
    fix: "Turn on two-factor authentication in your account, then try again.",
  },
  // ADR-103 §5: destructive Back Office actions need a code entered in the last five minutes.
  admin_step_up_required: {
    status: 403,
    title: "Confirm it is you",
    fix: "Enter the code from your authenticator app, then try again.",
  },
  // ADR-103: admins.write reaches only roles within the granter's own authority.
  admin_role_ceiling: {
    status: 403,
    title: "This role is above your own",
    fix: "Ask a super administrator to grant, change or revoke it.",
  },
  trial_already_active: {
    status: 409,
    title: "This workspace already has an active trial",
    fix: "Extend the current trial instead, or wait for it to end.",
  },
  trial_not_eligible: {
    status: 409,
    title: "This account has already used its free trial",
    fix: "Contact {contactEmail} to discuss a plan.",
  },
  trial_expired: {
    status: 403,
    title: "Your free trial has ended",
    fix: "Your work is kept. Contact {contactEmail} to choose a plan.",
  },
  trial_extension_refused: {
    status: 409,
    title: "This trial cannot be extended",
    fix: "{reason}",
  },
  plan_not_editable: {
    status: 409,
    title: "A published plan cannot be edited",
    fix: "Create the next version as a draft, then publish it.",
  },
  plan_not_found: {
    status: 404,
    title: "That plan does not exist",
    fix: "Check the plan key and version.",
  },
  // ADR-098 §1: the catalogue lifecycle.
  plan_key_taken: {
    status: 409,
    title: "A plan with the key {key} already exists",
    fix: "Choose another key, or create a new version of that plan.",
  },
  plan_draft_exists: {
    status: 409,
    title: "{key} already has a draft",
    fix: "Open the draft and edit it, or delete it before starting another.",
  },
  plan_not_published: {
    status: 409,
    title: "Only the published version can be retired",
    fix: "Open the published version of this plan.",
  },
  // ADR-098 §5: suspending a person.
  account_suspended: {
    status: 403,
    title: "This account is suspended",
    fix: "Contact {contactEmail} if you think this is a mistake.",
  },
  user_state: {
    status: 409,
    title: "This account is already {state}",
    fix: "Reload to see its current state.",
  },
  user_is_admin: {
    status: 409,
    title: "This person is a platform administrator",
    fix: "Revoke their administrator access first, then suspend the account.",
  },
  // ADR-098 §4: subscriptions, and what a suspended or lapsed workspace is told.
  workspace_suspended: {
    status: 403,
    title: "This workspace is suspended",
    fix: "Its agents do not answer until it is restored. Contact {contactEmail}; your agents, knowledge and conversations are kept.",
  },
  subscription_lapsed: {
    status: 403,
    title: "This workspace's subscription has ended",
    fix: "Its agents do not answer until it is renewed. Contact {contactEmail}; nothing was deleted.",
  },
  subscription_exists: {
    status: 409,
    title: "This workspace already has a subscription",
    fix: "Change its plan or extend its period instead.",
  },
  subscription_state: {
    status: 409,
    title: "That cannot be done to a {status} subscription",
    fix: "Reload to see its current state, then choose another action.",
  },
  plan_not_on_sale: {
    status: 409,
    title: "{key} is not on sale",
    fix: "Choose a published plan from the catalogue.",
  },
  // Paying through Polar (ADR-106).
  billing_not_configured: {
    status: 503,
    title: "Payments are not available yet",
    fix: "Contact {contactEmail} to subscribe, and we will set up your plan.",
  },
  plan_not_for_sale_online: {
    status: 409,
    title: "{key} cannot be bought online",
    fix: "Choose another plan, or ask us about this one through the contact page.",
  },
  billing_subscription_active: {
    status: 409,
    title: "This workspace already pays for a plan",
    fix: "Open Manage billing to change plan, update the card or cancel.",
  },
  billing_no_customer: {
    status: 409,
    title: "This workspace has not paid through us yet",
    fix: "Choose a plan first. Manage billing opens once a payment has gone through.",
  },
  billing_provider_failed: {
    status: 502,
    title: "The payment provider did not answer",
    fix: "Nothing was charged. Try again in a minute.",
  },
  billing_webhook_invalid: {
    status: 403,
    title: "This webhook is not signed by Polar",
    fix: "Check POLAR_WEBHOOK_SECRET against the endpoint in Polar's settings.",
  },
  billing_claim_missing: {
    status: 404,
    title: "There is no purchase to claim in this browser",
    fix: "Open the link from the browser you paid in, or write to {contactEmail} with the email on your receipt.",
  },
  billing_claim_waiting: {
    status: 409,
    title: "Your payment has not been confirmed yet",
    fix: "Wait a few seconds; this page checks again by itself.",
  },
  billing_claim_taken: {
    status: 409,
    title: "This purchase is already in use by a workspace",
    fix: "Open that workspace's Billing page, or write to {contactEmail}.",
  },
  billing_invoice_pending: {
    status: 409,
    title: "The invoice is being prepared",
    fix: "Try again in a minute.",
  },
  billing_invoice_needs_address: {
    status: 422,
    title: "Polar needs a billing name and address before it can issue this invoice",
    fix: "Add them under Manage billing, then download the invoice again.",
  },
  subscription_paid_through_polar: {
    status: 409,
    title: "This subscription is paid through Polar",
    fix: "Change, extend or cancel it in Polar, which bills the customer; suspending and resuming work here.",
  },
  billing_event_unmatched: {
    status: 422,
    title: "A Polar subscription could not be matched to a plan and workspace",
    fix: "Check the product's planPriceId metadata and the customer's external id, then redeliver the event from Polar.",
  },
  plan_catalog_full: {
    status: 409,
    title: "The catalogue holds {limit} plans",
    fix: "Retire and reuse a plan you no longer sell before adding another.",
  },
  admin_role_builtin: {
    status: 409,
    title: "A built-in role cannot be changed",
    fix: "Create a new role with the permissions you need.",
  },
  // Public registration is Google only (ADR-078 §9). Existing accounts keep signing in as before.
  registration_closed: {
    status: 403,
    title: "New accounts are created with Google",
    fix: "Choose Continue with Google to take a demo.",
  },

  internal_error: {
    status: 500,
    title: "Something went wrong on our side",
    fix: "Try again. If it continues, contact support with request id {requestId}.",
  },
  // ADR-112 to 114: the native inbox, contacts and channels.
  contact_phone_taken: {
    status: 409,
    title: "A contact with this phone number already exists",
    fix: "Open the existing contact, or use a different number.",
  },
  invalid_phone: {
    status: 400,
    title: "That phone number is not valid",
    fix: "Enter it with the country code, like +20 101 234 5678.",
  },
  cycle_resolved: {
    status: 409,
    title: "This conversation is resolved",
    fix: "A new message from the customer opens it again.",
  },
  thread_already_owned: {
    status: 409,
    title: "Someone else is handling this conversation",
    fix: "Ask a manager to assign it to you.",
  },
  no_agent_on_channel: {
    status: 409,
    title: "This channel has no agent to resume",
    fix: "Choose an agent in the channel settings first.",
  },
  ai_not_paused: {
    status: 409,
    title: "The agent is already handling this conversation",
    fix: "Nothing to resume.",
  },
  closing_summary_required: {
    status: 400,
    title: "Add a short summary before resolving",
    fix: "Write one line about how this conversation ended.",
  },
  snooze_needs_time: {
    status: 400,
    title: "Choose when to bring this conversation back",
    fix: "Pick a time, or snooze until the customer replies.",
  },
  snooze_in_past: {
    status: 400,
    title: "That time has already passed",
    fix: "Choose a time in the future.",
  },
  not_snoozed: { status: 409, title: "This conversation is not snoozed", fix: "Nothing to wake." },
  window_closed: {
    status: 409,
    title: "The reply window for this customer is closed",
    fix: "Send an approved template, or wait for the customer to write again.",
  },
  contact_opted_out: {
    status: 409,
    title: "This customer asked not to get marketing messages here",
    fix: "Send a utility template, or wait for the customer to write again.",
  },
  template_not_sendable: {
    status: 409,
    title: "This template cannot be sent",
    fix: "Choose a template WhatsApp has approved, or update the list and try again.",
  },
  template_account_missing: {
    status: 409,
    title: "Templates need the WhatsApp Business Account ID",
    fix: "Add the account ID and an access token in the channel's settings, then update the list.",
  },
  template_sync_failed: {
    status: 502,
    title: "WhatsApp did not return the templates: {message}",
    fix: "Check the account ID and the access token's permissions, then update the list again.",
  },
  channel_not_active: {
    status: 409,
    title: "This channel is paused or disconnected",
    fix: "Turn the channel on in Channels, then send again.",
  },
  send_not_retryable: {
    status: 409,
    title: "This message cannot be sent again",
    fix: "Only a failed message, or one marked as possibly delivered, can be retried.",
  },
  send_unknown_needs_confirmation: {
    status: 409,
    title: "This message may already have been delivered",
    fix: "Check the customer's phone or the provider, then confirm to send it again.",
  },
  new_activity_since_open: {
    status: 409,
    title: "The customer or a teammate wrote after you opened this",
    fix: "Read the new messages, then send again to confirm.",
  },
  channel_signature_invalid: {
    status: 401,
    title: "The signature on this webhook is not valid",
    fix: "Check the app secret saved in the channel settings matches the provider's.",
  },
  channel_unavailable: {
    status: 404,
    title: "This channel does not accept messages",
    fix: "Check the address, and that the channel is active.",
  },
  channel_desk_failed: {
    status: 502,
    title: "The chat desk did not answer",
    fix: "Try again in a minute. If it keeps failing, check the channel's Chatwoot address, inbox and token.",
  },
  // ADR-124 §4: drafting the web chat's popups with AI.
  popup_draft_no_pages: {
    status: 422,
    title: "The agent knows no pages of your website yet",
    fix: "Add your website to the agent's knowledge, wait for it to finish reading, then draft again.",
  },
  popup_draft_failed: {
    status: 502,
    title: "The popups could not be drafted",
    fix: "Try again. Check the model key in Settings → Models if it keeps failing.",
  },

  // ADR-115: pipelines, deals, tasks, labels and custom fields.
  pipeline_name_invalid: {
    status: 400,
    title: "The pipeline needs a name",
    fix: "Enter a name of up to 100 characters.",
  },
  pipeline_stages_invalid: {
    status: 400,
    title: "A pipeline needs 1 to 20 stages",
    fix: "Add at least one stage and no more than 20.",
  },
  pipeline_stage_name_invalid: {
    status: 400,
    title: "Every stage needs a name",
    fix: "Name each stage, up to 60 characters.",
  },
  pipeline_probability_invalid: {
    status: 400,
    title: "A stage's chance of winning must be from 0 to 100",
    fix: "Enter a whole number from 0 to 100.",
  },
  pipeline_requirement_unknown: {
    status: 400,
    title: "That stage requirement is not supported",
    fix: "Choose value, expected close, next step, or a custom field of the deal.",
  },
  pipeline_stage_duplicate: {
    status: 400,
    title: "Stage names must be different",
    fix: "Rename the repeated stage. Won and Lost are reserved.",
  },
  pipeline_stage_repeated: {
    status: 400,
    title: "A stage appears twice",
    fix: "Remove the repeated stage and save again.",
  },
  pipeline_stage_unknown: {
    status: 409,
    title: "A stage is no longer in this pipeline",
    fix: "Reload the pipeline and try again.",
  },
  pipeline_retire_repeated: {
    status: 400,
    title: "Choose one destination for each removed stage",
    fix: "Pick a single stage to receive each removed stage's deals.",
  },
  pipeline_retire_not_removed: {
    status: 400,
    title: "Only a removed stage can move its deals",
    fix: "Remove the stage first, or leave its deals where they are.",
  },
  pipeline_retire_target_invalid: {
    status: 400,
    title: "Deals can only move to a stage that stays",
    fix: "Choose a stage that is still in the pipeline.",
  },
  pipeline_stage_has_deals: {
    status: 409,
    title: "A removed stage still has open deals",
    fix: "Choose where its open deals should go.",
  },
  pipeline_archived: { status: 409, title: "This pipeline is archived", fix: "Restore it, or use another pipeline." },
  pipeline_default_cannot_archive: {
    status: 409,
    title: "The default pipeline cannot be archived",
    fix: "Make another pipeline the default first.",
  },
  pipeline_has_open_deals: {
    status: 409,
    title: "This pipeline still has open deals",
    fix: "Close or move them first.",
  },
  deal_not_open: { status: 409, title: "This deal is already closed", fix: "Reopen it to change it." },
  deal_stage_other_pipeline: {
    status: 400,
    title: "That stage belongs to another pipeline",
    fix: "Choose a stage of this deal's pipeline.",
  },
  deal_use_won_lost: {
    status: 400,
    title: "Close a deal with Won or Lost",
    fix: "Use the Won or Lost action instead of moving it.",
  },
  deal_stage_archived: {
    status: 400,
    title: "That stage was removed from the pipeline",
    fix: "Choose a stage that is still there.",
  },
  deal_same_stage: { status: 400, title: "The deal is already in this stage", fix: "Choose a different stage." },
  deal_stage_requirements: {
    status: 409,
    title: "The deal is missing something this stage needs",
    fix: "Fill in {missing}, or ask a manager to move it anyway.",
  },
  deal_won_requirements: {
    status: 409,
    title: "The deal is missing something it needs to be won",
    fix: "Fill in {missing}, or ask a manager to close it anyway.",
  },
  deal_override_forbidden: {
    status: 403,
    title: "Only a manager can move past a missing requirement",
    fix: "Ask a manager, or fill in what is missing.",
  },
  deal_override_reason_required: {
    status: 400,
    title: "Say why you are moving it anyway",
    fix: "Write a short reason.",
  },
  deal_lost_reason_invalid: {
    status: 400,
    title: "Choose one of the lost reasons",
    fix: "Pick a reason from the list.",
  },
  deal_lost_note_too_long: { status: 400, title: "The note is too long", fix: "Keep it to 1,000 characters." },
  deal_already_open: { status: 409, title: "This deal is already open", fix: "Nothing to reopen." },
  deal_reopen_reason_required: { status: 400, title: "Say why you are reopening it", fix: "Write a short reason." },
  deal_next_step_required: {
    status: 400,
    title: "Set a next step, or say why there is none",
    fix: "Write the next step, or the reason nothing is planned.",
  },
  deal_next_step_too_long: { status: 400, title: "The next step is too long", fix: "Keep it to 300 characters." },
  deal_title_invalid: { status: 400, title: "The deal needs a title", fix: "Enter a title of up to 200 characters." },
  deal_value_negative: { status: 400, title: "The value cannot be negative", fix: "Enter zero or more." },
  deal_value_too_large: { status: 400, title: "The value is too large", fix: "Enter a smaller amount." },
  deal_currency_invalid: {
    status: 400,
    title: "That currency is not supported",
    fix: "Choose AED, SAR, QAR, KWD, BHD, OMR, EGP, USD, EUR or GBP.",
  },
  deal_value_from_lines: {
    status: 409,
    title: "The value comes from the deal's lines",
    fix: "Change the lines instead of the value.",
  },
  deal_closed: {
    status: 409,
    title: "A closed deal keeps its value and lines",
    fix: "Reopen the deal before changing them.",
  },
  deal_lines_too_many: { status: 400, title: "A deal can have up to 50 lines", fix: "Remove some lines." },
  deal_line_invalid: {
    status: 400,
    title: "A line is not valid",
    fix: "Give every line a description, a quantity above 0 (up to two decimals), a price and a discount from 0 to 100.",
  },
  custom_field_invalid: {
    status: 400,
    title: "A custom field value is not valid",
    fix: "Check the value against the field's type and options.",
  },
  custom_field_key_taken: {
    status: 409,
    title: "A field with this key already exists",
    fix: "Choose a different key.",
  },
  label_name_taken: { status: 409, title: "A label with this name already exists", fix: "Choose a different name." },
  lost_reason_code_taken: {
    status: 409,
    title: "A lost reason with this code already exists",
    fix: "Choose a different code.",
  },
  task_title_invalid: { status: 400, title: "The task needs a title", fix: "Enter a title of up to 200 characters." },
  task_description_too_long: { status: 400, title: "The description is too long", fix: "Keep it to 2,000 characters." },
  task_reminder_after_due: {
    status: 400,
    title: "The reminder must be before the due time",
    fix: "Move the reminder earlier.",
  },
  task_reminder_needs_due: { status: 400, title: "Set a due time to add a reminder", fix: "Add a due time first." },
  task_not_open: { status: 409, title: "Only an open task can be changed", fix: "Reopen it first." },
  task_already_done: { status: 409, title: "This task is already done", fix: "Reopen it to change it." },
  task_cancelled: { status: 409, title: "This task was cancelled", fix: "Reopen it first." },
  task_already_open: { status: 409, title: "This task is already open", fix: "Nothing to reopen." },
  task_outcome_too_long: { status: 400, title: "The outcome is too long", fix: "Keep it to 1,000 characters." },
  task_reminder_not_due: { status: 400, title: "The reminder is not due yet", fix: "Nothing to send." },
  task_reminder_already_fired: { status: 409, title: "The reminder was already sent", fix: "Nothing to send." },

  // ADR-139: tickets.
  ticket_already_open: {
    status: 409,
    title: "This conversation already has an open ticket",
    fix: "Use that ticket, or solve it first.",
  },
  ticket_already_owned: {
    status: 409,
    title: "Someone else has this ticket",
    fix: "Ask a manager to assign it to you.",
  },
  ticket_solved: { status: 409, title: "This ticket is solved", fix: "Reopen it to change it." },
  ticket_not_solved: { status: 409, title: "This ticket is not solved", fix: "Nothing to reopen." },

  // ADR-116: cards.
  card_name_taken: { status: 409, title: "A card with this name already exists", fix: "Choose a different name." },

  // ADR-120: integration connections.
  connector_request_failed: {
    status: 502,
    title: "The connector request failed",
    fix: "Check the connection and the configured tool.",
  },
  connector_test_write_requires_confirmation: {
    status: 409,
    title: "This test cannot write to the provider",
    fix: "Use a confirmed live card test with a test account.",
  },
  connector_write_conflict: {
    status: 409,
    title: "This tool call already has a different write",
    fix: "Review this call in the run timeline.",
  },
  web_chat_origin_not_allowed: {
    status: 403,
    title: "This website is not allowed to open this chat",
    fix: "Add the website's address to the chat's allowed websites in Channels.",
  },
  approval_unavailable: {
    status: 409,
    title: "This action needs a person's approval, and no one can approve it in this conversation",
    fix: "A person was asked to take over. If this tool may act without anyone confirming, change its approval in the agent's tools.",
  },
  connector_write_uncertain: {
    status: 409,
    title: "The provider write could not be confirmed",
    fix: "Verify the result at the provider before retrying.",
  },
  image_generation_failed: {
    status: 502,
    title: "The image could not be made",
    fix: "Try again with a simpler description, or choose the other image provider on the card.",
  },
  image_turn_limit: {
    status: 429,
    title: "This reply already has its images",
    fix: "Each reply can make up to 2 images. Send the ones made so far.",
  },
  image_budget_exceeded: {
    status: 429,
    title: "This month's images are used up",
    fix: "The workspace reached its monthly image limit. It resets on the first of the month.",
  },
  ai_task_failed: {
    status: 502,
    title: "The AI task did not return an answer",
    fix: "Try again, or shorten the text the agent sends.",
  },
  // ADR-130: e-mail sent for an agent.
  email_recipient_missing: {
    status: 422,
    title: "No address to send to",
    fix: "Ask the customer to sign in, or let the card use a typed address.",
  },
  email_limit_reached: {
    status: 429,
    title: "The email limit is reached",
    fix: "Try again tomorrow.",
  },
  mail_rejected: {
    status: 502,
    title: "The mail server refused the message",
    fix: "Check the sending address, then try again.",
  },
  mail_login_rejected: {
    status: 422,
    title: "The mail server refused the sign-in",
    fix: "Check the password, or use an app password.",
  },
  // ADR-137: a customer's own database.
  database_login_rejected: {
    status: 422,
    title: "The database refused the sign-in",
    fix: "Check the username, the password and the database name.",
  },
  database_query_refused: {
    status: 422,
    title: "This query cannot be used",
    fix: "Write one query that only reads.",
  },
  database_query_failed: {
    status: 422,
    title: "The database could not run the query",
    fix: "Correct the query, then try it again.",
  },
  database_timeout: {
    status: 504,
    title: "The database took too long to answer",
    fix: "Make the query narrower, or add an index for what it looks up.",
  },
  database_customer_value_missing: {
    status: 422,
    title: "This customer's record has no {key}",
    fix: "Ask the customer to sign in, or take this value from the conversation instead.",
  },
  integration_credentials_rejected: {
    status: 422,
    title: "{provider} did not accept these details",
    fix: "Check the account details in the form and try again.",
  },
  integration_google_key_invalid: {
    status: 422,
    title: "The Google service account key is invalid",
    fix: "Download a JSON key for the service account and use the entire file.",
  },
  integration_unreachable: {
    status: 502,
    title: "{provider} could not be reached",
    fix: "Check the address and that the service is online, then try again.",
  },
  integration_name_taken: {
    status: 409,
    title: "A connection with this name already exists",
    fix: "Choose a different name.",
  },
} as const satisfies Record<string, { status: number; title: string; fix: string }>;

export type ErrorCode = keyof typeof ERRORS;
export const ErrorCode = z.enum(Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]]);

/** RFC 9457 problem document returned by every API on failure. */
export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: ErrorCode,
  detail: z.string().optional(),
  fix: z.string(),
  requestId: z.string(),
  /** What a refusal names, such as the stage requirements a deal is missing; for screens that list them. */
  params: z.record(z.string(), z.string()).optional(),
  errors: z.array(z.object({ path: z.string(), code: z.string(), message: z.string() })).optional(),
  /** `revision_conflict` only: the server's copy, so the client can merge or reload (architecture §3). */
  current: z.object({ rev: z.number().int(), doc: z.unknown() }).optional(),
});
export type Problem = z.infer<typeof Problem>;

/** Fill `{placeholders}` in a title or fix sentence. Unknown placeholders are left as-is. */
export const fill = (text: string, params: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));

/** Field-level validation copy, kept beside the problem catalogue. */
export const FIELD_ERRORS = {
  mixedEmbeddingModels: "Choose knowledge bases that use the same embedding model, or search them separately.",
  providerAddressRequired: "Enter the HTTPS address of this provider's server.",
  unknownModel: "{model} is not available. Choose a model from the list.",
  modelNotInPlan: "{model} is not included in your plan. Choose another model or upgrade the plan.",
  wrongModelKind: "{model} cannot be used here. Choose a {kind} model.",
} as const;
