import { agencyEn } from "./agency";
import { agentSettingsEn } from "./agent-settings";
import { agentsHomeEn } from "./agents-home";
import { billingEn } from "./billing";
import { buildEn } from "./build";
import { cardsEn } from "./cards";
import { connectionsEn } from "./connections";
import { conversationsEn } from "./conversations";
import { crmEn } from "./crm";
import { inboxEn } from "./inbox";
import { inspectorEn } from "./inspector";
import { knowledgeEn } from "./knowledge";
import { tablesEn } from "./tables";
import { versionsEn } from "./versions";
import { workspaceEn } from "./workspace";
import { workspaceExtrasEn } from "./workspace-extras";

/**
 * English is the source catalogue (ADR-066 WP3): its keys define `MessageKey`, and every other
 * locale is typed as `Record<MessageKey, string>`, so a missing or misspelt translation is a
 * typecheck failure rather than a string that silently falls back at runtime.
 *
 * Keys are flat and dotted, grouped by screen. Copy follows design system §3: sentence case, one
 * verb per action, and errors that say what happened and how to fix it.
 */
export const en = {
  // Brand lockup. The one deliberate bilingual exception (ADR-066); not translated.
  "brand.name": "Wakeelk",
  "brand.nameAr": "وكيلك",

  // Left panel.
  "auth.home.label": "Wakeelk home",
  "auth.hero.heading": "Agents that work the way your team does.",
  "auth.hero.description": "Build them, test them on real conversations, and put them to work in Arabic and English.",

  // Shared controls.
  "auth.signIn.withEmail": "or with email",
  "auth.scene.agent": "Support agent",
  "auth.scene.live": "Live",
  "auth.scene.question": "Where is my order 10482?",
  "auth.scene.answer": "It shipped this morning and arrives tomorrow. I sent the tracking link to your email.",
  "auth.show.title": "Agents",
  "auth.show.week": "This week",
  "auth.show.messages": "Messages",
  "auth.show.live": "Live agents",
  "auth.show.errors": "Errors",
  "auth.show.hrAgent": "HR assistant",
  "auth.show.draft": "Draft",
  "auth.show.reading": "Reading your website",
  "auth.show.pagesRead": "pages read",
  "auth.show.connects": "Connects with",
  "auth.show.webChat": "Website chat",
  "auth.show.pauseLogos": "Pause the logos",
  "auth.show.signUpHeading": "From your website to a working agent.",
  "auth.show.signUpLine": "Add your site and your files. Your agent reads them and is ready to test in minutes.",
  "auth.language.label": "Language",
  "auth.theme.toLight": "Switch to light theme",
  "auth.theme.toDark": "Switch to dark theme",
  "auth.password.hint": "{min} to {max} characters",
  "auth.password.meter": "Password strength",
  "auth.password.requirements": "What makes a valid password?",
  "auth.password.rule": "A password needs {min} to {max} characters. That is the only rule.",
  "auth.password.advice": "Length helps more than symbols. A few unrelated words is a good one.",
  "auth.password.tooShort": "Too short",
  "auth.password.weak": "Weak",
  "auth.password.fair": "Fair",
  "auth.password.good": "Good",
  "auth.password.strong": "Strong",
  "auth.password.show": "Show password",
  "auth.password.hide": "Hide password",

  // Sign in.
  "auth.signIn.heading": "Welcome back",
  "auth.signIn.subtitle": "Sign in to your Wakeelk workspace",
  "auth.signIn.email": "Email address",
  "auth.signIn.password": "Password",
  "auth.signIn.remember": "Remember me",
  "auth.signIn.forgot": "Forgot password?",
  "auth.signIn.submit": "Sign in",
  "auth.signIn.pending": "Signing in…",
  "auth.notice.passwordUpdated": "Password updated. Sign in with your new password.",
  "auth.notice.emailVerified": "Email verified. Sign in to continue.",
  "auth.notice.sessionExpired": "Your session expired. Sign in again.",
  "auth.signOut.action": "Sign out",
  "auth.signOut.pending": "Signing out…",
  "auth.signIn.withGoogle": "Continue with Google",
  "auth.signIn.createQuestion": "New to Wakeelk?",
  "auth.signIn.createAction": "Take a demo",

  // Sign up.
  "auth.demo.back": "Back to sign in",
  "auth.demo.heading": "Take a demo",
  "auth.demo.subtitle": "48 hours of Wakeelk, free",
  "auth.demo.body":
    "Sign in with Google and your workspace opens straight away. Nothing is charged, and we do not ask for a card.",
  "auth.demo.noProvider": "Google sign-in is not set up on this deployment",
  "auth.demo.noProviderFix": "Nobody can start a demo until it is. Sign in below if you already have an account.",
  "auth.demo.or": "or",
  "auth.demo.submit": "Start my free trial",
  "auth.demo.verifyNote":
    "We send a link to confirm your address. Open it to finish setting up and start your 48 hours.",
  "auth.demo.pointDuration": "Your trial runs for 48 hours from the moment you start it.",
  "auth.demo.pointNoCard": "No card, no invoice, and nothing renews.",
  "auth.demo.pointKeep": "When it ends, your work stays. Talk to us to carry on.",
  "auth.signUp.heading": "Create your account",
  "auth.signUp.subtitle": "Start building agents on Wakeelk",
  "auth.signUp.name": "Full name",
  "auth.signUp.email": "Email address",
  "auth.signUp.password": "Password",
  "auth.signUp.passwordHelp": "At least 8 characters.",
  "auth.signUp.confirm": "Confirm password",
  "auth.signUp.confirmHelp": "Type the same password again.",
  "auth.signUp.submit": "Create account",
  "auth.signUp.pending": "Creating your account…",
  "auth.signUp.haveAccountQuestion": "Already have an account?",
  "auth.signUp.haveAccountAction": "Sign in",

  // Forgot password.
  "auth.forgot.heading": "Reset your password",
  "auth.forgot.subtitle": "We will email you a link to choose a new password",
  "auth.forgot.email": "Email address",
  "auth.forgot.submit": "Send reset link",
  "auth.forgot.pending": "Sending…",
  "auth.forgot.sentHeading": "Check your email",
  "auth.verifyRequired.heading": "Confirm your email address",
  "auth.verifyRequired.subtitle": "One more step before your workspace",
  "auth.verifyRequired.body": "We sent a link to {email}. Open it to finish setting up your workspace.",
  "auth.verifyRequired.resend": "Send the link again",
  "auth.verifyRequired.sent": "Sent. It can take a minute to arrive.",
  "auth.verifyRequired.pending": "Sending…",
  "auth.forgot.sentBody": "If an account exists for {email}, a reset link is on its way. The link expires in one hour.",
  "auth.forgot.back": "Back to sign in",

  // Reset password.
  "auth.reset.heading": "Choose a new password",
  "auth.reset.subtitle": "Your new password replaces the old one on every device",
  "auth.reset.password": "New password",
  "auth.reset.confirm": "Confirm new password",
  "auth.reset.submit": "Save new password",
  "auth.reset.pending": "Saving…",
  "auth.reset.doneHeading": "Password changed",
  "auth.reset.doneBody": "Sign in with your new password.",
  "auth.reset.invalidHeading": "This link no longer works",
  "auth.reset.invalidBody": "Reset links expire after one hour and can be used once. Request a new one.",
  "auth.reset.requestNew": "Request a new link",

  // Email verification.
  "auth.verify.heading": "Verify your email",
  "auth.verify.subtitle": "We sent a verification link to {email}",
  "auth.verify.resend": "Resend the link",
  "auth.verify.pending": "Sending…",
  "auth.verify.resent": "A new link is on its way.",
  "auth.verify.doneHeading": "Email verified",
  "auth.verify.doneBody": "Your email address is confirmed.",
  "auth.verify.continue": "Continue",
  "auth.verify.invalidHeading": "This link no longer works",
  "auth.verify.invalidBody": "Verification links expire after one hour. Request a new one.",

  // First workspace.
  "auth.newWorkspace.heading": "New workspace",
  "auth.newWorkspace.subtitle": "A workspace holds your agents, knowledge and conversations",
  "auth.newWorkspace.name": "Name",
  "auth.newWorkspace.nameHelp": "Usually your company or team.",
  "auth.newWorkspace.slug": "Address",
  "auth.newWorkspace.slugHelp": "Lower-case letters, digits and dashes.",
  "auth.newWorkspace.submit": "Create workspace",
  "auth.newWorkspace.pending": "Creating…",

  // Invitation.
  "auth.invite.heading": "Join workspace",
  "auth.invite.subtitle": "You were invited to a Wakeelk workspace",
  "auth.invite.body": "Joining gives you the role the invitation was sent with.",
  "auth.invite.submit": "Join workspace",
  "auth.invite.pending": "Joining…",

  // Two-step verification (ADR-066 §D).
  "auth.mfa.challengeHeading": "Two-step verification",
  "auth.mfa.challengeSubtitle": "Enter the code from your authenticator app",
  "auth.mfa.code": "Six-digit code",
  "auth.mfa.verify": "Verify",
  "auth.mfa.pending": "Checking…",
  "auth.mfa.useRecovery": "Use a recovery code instead",
  "auth.mfa.useCode": "Use your authenticator instead",
  "auth.mfa.recoveryCode": "Recovery code",
  "auth.mfa.recoveryHeading": "Use a recovery code",
  "auth.mfa.recoverySubtitle": "Each code works once",
  // Account security: setting up two-step verification (Back Office access).
  "security.heading": "Two-step verification",
  "security.subtitle": "Protect your account with a code from an authenticator app",
  "security.onTitle": "Two-step verification is on",
  "security.onBody":
    "Each sign-in asks for a code from your authenticator app. You can now open the Back Office if you are an administrator.",
  "security.offBody":
    "You need it to open the Back Office, and it keeps your account safe if someone learns your sign-in.",
  "security.start": "Set up two-step verification",
  "security.starting": "Preparing…",
  "security.passwordLabel": "Your password",
  "security.passwordHelp": "Your account has a password, so enter it to continue.",
  "security.step1": "1. Scan this code with Google Authenticator, Microsoft Authenticator or 1Password.",
  "security.manual": "Can't scan? Enter this key in the app",
  "security.step2": "2. Keep these recovery codes somewhere safe. Each one works once if you lose your phone.",
  "security.copyCodes": "Copy recovery codes",
  "security.copied": "Copied",
  "security.step3": "3. Enter the six-digit code the app shows.",
  "security.confirm": "Turn it on",
  "security.confirming": "Checking…",
  "security.signInAgain": "Sign in again",
  "security.openBackOffice": "Open the Back Office",
  "security.back": "Back to the Studio",
  "security.qrLabel": "QR code to scan with your authenticator app",
  "auth.error.mfaInvalid": "That code is not correct. Codes change every 30 seconds.",
  // Validation and errors.
  "auth.error.required": "This field is required.",
  "auth.error.invalidEmail": "Enter a valid email address.",
  "auth.error.passwordTooShort": "Use at least 8 characters.",
  "auth.error.passwordMismatch": "The two passwords do not match.",
  "auth.error.invalidCredentials": "Incorrect email or password. Check both and try again.",
  "auth.error.tooManyAttempts": "Too many sign-in attempts. Wait a minute and try again.",

  // Generic.
  "standing.suspended.title": "This workspace is suspended",
  "standing.suspended.body":
    "Its agents do not answer, in live chats or in tests, until it is restored. Contact {email}; your agents, knowledge and conversations are kept.",
  "standing.lapsed.title": "This workspace's subscription has ended",
  "standing.lapsed.body":
    "The period ended on {end} and its agents stopped answering on {stop}. Contact {email} to renew; nothing was deleted.",
  "standing.grace.title": "Your subscription period ended on {end}",
  "standing.grace.body": "Your agents keep answering until {stop}. Contact {email} to renew before then.",
  "common.unexpectedTitle": "Something went wrong on our side",
  "common.unexpectedFix": "Reload the page and try again.",
  "common.retry": "Try again",
  "common.dismiss": "Dismiss",
  "account.menu": "Account",
  "account.security": "Account security",
  "account.billing": "Subscription and invoices",
  "account.backOffice": "Back Office",
  "account.language": "Language",
  "account.toLight": "Switch to the light theme",
  "account.toDark": "Switch to the dark theme",
  "account.controls": "Theme, language and account",
  "account.signOut": "Sign out",
  "rail.expand": "Expand the sidebar",
  "rail.collapse": "Collapse the sidebar",
  ...versionsEn,
  ...conversationsEn,
  ...agentSettingsEn,
  "webChat.nav": "Web chat",
  "webChat.nav.identity": "Identity",
  "webChat.nav.appearance": "Appearance",
  "webChat.nav.popups": "Popups",
  "webChat.nav.deploy": "Deploy",
  ...workspaceExtrasEn,
  ...billingEn,
  ...workspaceEn,
  ...agencyEn,
  ...connectionsEn,
  ...inboxEn,
  "integrations.tab": "Integrations",
  ...crmEn,
  ...cardsEn,
  ...tablesEn,
  ...knowledgeEn,
  ...buildEn,
  ...agentsHomeEn,
  ...inspectorEn,
} as const;

/** Every key the application may ask for. */
export type MessageKey = keyof typeof en;
