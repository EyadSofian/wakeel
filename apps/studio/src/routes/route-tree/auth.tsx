// The routes outside a workspace: sign-in and sign-up, password recovery, email verification,
// account security, a new workspace, accepting an invite and claiming a plan paid before signing up.
import { createRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RequireSession } from "../../shell/RequireSession";
import { rootRoute } from "./root";
import {
  AcceptInvite,
  BillingWelcome,
  ForgotPassword,
  NewWorkspace,
  ResetPassword,
  SecurityScreen,
  SignIn,
  SignUp,
  VerifyEmail,
} from "./screens";

/*
 * What a screen may say after a redirect. An enum, not a message and not a URL: the sending screen
 * names an outcome and the receiving screen owns the words, so nothing arrives from the address bar
 * that can be rendered, translated wrongly, or used to point somewhere else.
 */
/*
 * "signed-out" was here and is deliberately gone. Signing out already shows the sign-in
 * screen, which is the whole message; a banner saying it happened is a second telling of
 * something the person just did on purpose. The others survive because each reports something
 * the person cannot otherwise see: a password that changed, an address that was confirmed, a
 * session that ended without them asking.
 */
export const AUTH_NOTICES = ["password-updated", "email-verified", "session-expired"] as const;
export type AuthNotice = (typeof AUTH_NOTICES)[number];

const redirectSearch = z.object({
  redirect: z.string().max(2000).optional(),
  notice: z.enum(AUTH_NOTICES).optional(),
});

export const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  validateSearch: redirectSearch,
  component: function SignInRoute() {
    const { redirect: to, notice } = signInRoute.useSearch();
    return <SignIn {...(to === undefined ? {} : { redirect: to })} {...(notice === undefined ? {} : { notice })} />;
  },
});

export const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-up",
  validateSearch: redirectSearch,
  component: function SignUpRoute() {
    const { redirect: to } = signUpRoute.useSearch();
    return <SignUp {...(to === undefined ? {} : { redirect: to })} />;
  },
});

const tokenSearch = z.object({ token: z.string().max(512).optional() });

export const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  component: ForgotPassword,
});

export const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  validateSearch: tokenSearch,
  component: function ResetPasswordRoute() {
    const { token } = resetPasswordRoute.useSearch();
    return <ResetPassword token={token} />;
  },
});

export const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/verify-email",
  validateSearch: tokenSearch,
  component: function VerifyEmailRoute() {
    const { token } = verifyEmailRoute.useSearch();
    return <VerifyEmail token={token} />;
  },
});

/** Account security (ADR-078 §3): two-step verification, which the Back Office requires. */
export const securityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account/security",
  component: () => <RequireSession>{() => <SecurityScreen />}</RequireSession>,
});

export const newWorkspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/new",
  component: () => <RequireSession>{() => <NewWorkspace />}</RequireSession>,
});

export const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite/$token",
  component: function InviteRoute() {
    const { token } = inviteRoute.useParams();
    return <RequireSession>{() => <AcceptInvite token={token} />}</RequireSession>;
  },
});

/**
 * Where Polar sends a buyer who paid from the pricing page (ADR-106 amendment 9). Open to anyone: a
 * buyer without an account is shown the way to one. Polar appends `?checkout=<id>`; it is accepted so
 * the address is valid, and ignored, because the redirect proves nothing.
 */
export const billingWelcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/billing/welcome",
  validateSearch: (search: Record<string, unknown>): { checkout?: string } =>
    typeof search["checkout"] === "string" && search["checkout"] !== "" ? { checkout: search["checkout"] } : {},
  component: BillingWelcome,
});
