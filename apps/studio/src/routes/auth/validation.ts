import type { MessageKey } from "../../i18n";

/**
 * Client-side form checks for the auth screens (ADR-066 §4).
 *
 * These exist to answer the user before a round trip, not to enforce anything: the server is the
 * authority and rejects the same cases independently (`minPasswordLength` in `packages/auth`).
 * Pure, so it is table-tested without a DOM, and it returns message keys rather than sentences so
 * every message stays in the catalogues.
 */

/** Must match `emailAndPassword.minPasswordLength` in packages/auth/src/auth.ts. */
export const MIN_PASSWORD_LENGTH = 8;

export type AuthField = "name" | "email" | "password" | "confirm";

/** Deliberately permissive: the server and the mail round trip are the real test of an address. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type FieldProblems = Partial<Record<AuthField, MessageKey>>;

export function validateSignUp(input: {
  name: string;
  email: string;
  password: string;
  confirm: string;
}): FieldProblems {
  const problems: FieldProblems = {};
  if (input.name.trim() === "") problems.name = "auth.error.required";

  if (input.email.trim() === "") problems.email = "auth.error.required";
  else if (!EMAIL.test(input.email.trim())) problems.email = "auth.error.invalidEmail";

  if (input.password === "") problems.password = "auth.error.required";
  else if (input.password.length < MIN_PASSWORD_LENGTH) problems.password = "auth.error.passwordTooShort";

  if (input.confirm === "") problems.confirm = "auth.error.required";
  // Only complain about a mismatch once the password itself is usable, so one mistake is one message.
  else if (problems.password === undefined && input.confirm !== input.password)
    problems.confirm = "auth.error.passwordMismatch";

  return problems;
}

export function validateSignIn(input: { email: string; password: string }): FieldProblems {
  const problems: FieldProblems = {};
  if (input.email.trim() === "") problems.email = "auth.error.required";
  else if (!EMAIL.test(input.email.trim())) problems.email = "auth.error.invalidEmail";
  // No length check on sign in: the rule may have changed since the account was made, and telling
  // someone their password is "too short" before checking it leaks the rule for no benefit.
  if (input.password === "") problems.password = "auth.error.required";
  return problems;
}
