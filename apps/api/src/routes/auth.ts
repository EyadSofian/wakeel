import type { SessionView } from "@wakeel/auth";
import {
  ForgotPasswordRequest,
  ResetPasswordRequest,
  SessionResponse,
  SignInRequest,
  SignUpRequest,
  VerifyEmailRequest,
} from "@wakeel/contracts";
import type { FastifyInstance } from "fastify";
import { requestContext, requireSession, requireStudioOrigin } from "../session";
import type { StudioDeps } from "../studio";

export type AuthRoutesOptions = Pick<StudioDeps, "auth" | "studioOrigin">;

const toResponse = (s: SessionView): SessionResponse =>
  SessionResponse.parse({ user: s.user, expiresAt: s.expiresAt.toISOString(), csrfToken: s.csrfToken });

/** `/v1/auth/*`: sign up, sign in, sign out and the current session (task 1.2). */
export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions): Promise<void> {
  const { auth, studioOrigin } = options;

  app.post("/v1/auth/sign-up", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = SignUpRequest.parse(request.body);
    const { value, setCookie } = await auth.signUp(body, requestContext(request));
    return reply.code(201).header("set-cookie", setCookie).send(toResponse(value));
  });

  app.post("/v1/auth/sign-in", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = SignInRequest.parse(request.body);
    const { value, setCookie } = await auth.signIn(body, requestContext(request));
    return reply.code(200).header("set-cookie", setCookie).send(toResponse(value));
  });

  app.post("/v1/auth/sign-out", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const { setCookie } = await auth.signOut(requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  app.get("/v1/auth/session", async (request, reply) => {
    const session = await requireSession(auth, studioOrigin, request, reply);
    // A session response must never be cached by a browser or proxy.
    return reply.header("cache-control", "no-store").send(toResponse(session));
  });
  /**
   * Starts a password reset. Always 202, whether or not the address has an account: a different
   * answer here would turn this endpoint into a way to enumerate registered addresses.
   */
  app.post("/v1/auth/password/forgot", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = ForgotPasswordRequest.parse(request.body);
    await auth.requestPasswordReset(body.email, requestContext(request));
    return reply.code(202).send();
  });

  /** Finishes a reset. The token is single-use and expires in an hour. */
  app.post("/v1/auth/password/reset", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = ResetPasswordRequest.parse(request.body);
    await auth.resetPassword(body.token, body.password, requestContext(request));
    return reply.code(204).send();
  });

  /** Sends or resends the verification link for the signed-in account. */
  app.post("/v1/auth/email/send-verification", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    await auth.sendVerificationEmail(requestContext(request));
    return reply.code(202).send();
  });

  /** Confirms an address from the link. No session is needed: the token is the proof. */
  app.post("/v1/auth/email/verify", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = VerifyEmailRequest.parse(request.body);
    await auth.verifyEmail(body.token, requestContext(request));
    return reply.code(204).send();
  });

  /** Signs the account out everywhere else; this browser stays signed in. */
  app.post("/v1/auth/sessions/revoke-others", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    await auth.revokeOtherSessions(requestContext(request));
    return reply.code(204).send();
  });
}
