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
  "auth.hero.prompt1": "How do I build an agent for my team?",
  "auth.hero.prompt2": "Answer customers in Arabic and English.",
  "auth.hero.prompt3": "Connect this to our knowledge base.",
  "auth.hero.heading": "Agents that work the way your team does.",
  "auth.hero.description": "Build them, test them on real conversations, and put them to work in Arabic and English.",

  // Shared controls.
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
  "auth.signIn.social": "Or continue with",
  "auth.signIn.withGoogle": "Continue with Google",
  "auth.signIn.createQuestion": "New to Wakeelk?",
  "auth.signIn.createAction": "Take a demo",

  // The way out of every auth screen that is not sign-in itself. One sentence, used by all of them.
  "auth.backToSignIn": "Back to sign in",

  /*
   * Social sign-in failures. The provider redirects the browser back with a code of its own, so
   * these are what the person reads when that code is not success. Each says what happened and
   * what to do; none of them repeats the provider's wording.
   */
  "auth.provider.notLinked": "This email already has a Wakeelk password",
  "auth.provider.notLinkedFix":
    "Confirm the address from the link we emailed, then Google will sign you in. You can also sign in with your password.",
  "auth.provider.signUpClosed": "New accounts are closed right now",
  "auth.provider.signUpClosedFix": "Sign in with an existing account, or try again later.",
  "auth.provider.expired": "That sign-in took too long",
  "auth.provider.expiredFix": "Start again from the Google button below.",
  "auth.provider.declined": "Google sign-in was not completed",
  "auth.provider.declinedFix": "Choose an account and allow access, or sign in with your password.",
  "auth.provider.failed": "We could not finish signing you in with Google",
  "auth.provider.failedFix": "Try again, or sign in with your email and password.",

  // Sign up.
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
  // Shown while this tab watches for the address being confirmed somewhere else, such as a phone.
  "auth.verifyRequired.watching": "Waiting for you to open the link. This page updates by itself.",
  "auth.verifyRequired.confirmed": "Address confirmed. Carrying on.",
  "auth.forgot.sentBody": "If an account exists for {email}, a reset link is on its way. The link expires in one hour.",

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
  "auth.error.mfaInvalid": "That code is not correct. Codes change every 30 seconds.",
  // Validation and errors.
  "auth.error.required": "This field is required.",
  "auth.error.invalidEmail": "Enter a valid email address.",
  "auth.error.passwordTooShort": "Use at least 8 characters.",
  "auth.error.passwordMismatch": "The two passwords do not match.",
  "auth.error.invalidCredentials": "Incorrect email or password. Check both and try again.",
  "auth.error.tooManyAttempts": "Too many sign-in attempts. Wait a minute and try again.",

  // Generic.
  "common.unexpectedTitle": "Something went wrong on our side",
  "common.unexpectedFix": "Reload the page and try again.",
  "common.retry": "Try again",
  "common.dismiss": "Dismiss",
} as const;

/** Every key the application may ask for. */
export type MessageKey = keyof typeof en;
