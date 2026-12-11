/**
 * How strong a password looks, for the bar under the field.
 *
 * **Advisory only.** The rule the server enforces is length, 8 to 128 characters, and nothing
 * else; `PASSWORD_MIN_LENGTH` and `PASSWORD_MAX_LENGTH` in `@wakeel/contracts` are the authority.
 * This function exists to give someone a reason to choose a better password, not to add a
 * requirement the API would not apply — a meter that refuses what the server accepts is a lie
 * about the product.
 *
 * It never leaves the browser: the caller passes the value, gets a band back, and the value is
 * not stored, logged or sent anywhere.
 */

/** The bands the bar can show. `tooShort` is the only one that means "the server will refuse". */
export type PasswordBand = "empty" | "tooShort" | "weak" | "fair" | "strong";

export interface PasswordAssessment {
  band: PasswordBand;
  /** How much of the bar to fill, 0 to 1. */
  fill: number;
  /** Whether the server's own rule is satisfied. The form's validation uses this, not the band. */
  meetsMinimum: boolean;
}

/**
 * Character classes present, which is a rough stand-in for variety. Deliberately crude: a real
 * entropy estimate would need a dictionary, and a crude number presented modestly is more honest
 * than a precise-looking one that is also wrong.
 */
function variety(value: string): number {
  let classes = 0;
  if (/[a-z]/.test(value)) classes++;
  if (/[A-Z]/.test(value)) classes++;
  if (/[0-9]/.test(value)) classes++;
  if (/[^A-Za-z0-9]/.test(value)) classes++;
  return classes;
}

export function assessPassword(value: string, minimum: number): PasswordAssessment {
  if (value === "") return { band: "empty", fill: 0, meetsMinimum: false };

  if (value.length < minimum) {
    // Fills in proportion to how close it is, so the bar moves while someone types.
    return { band: "tooShort", fill: Math.max(0.08, value.length / minimum / 3), meetsMinimum: false };
  }

  /*
   * Past the minimum, length matters more than variety: a long passphrase of plain words beats a
   * short one with a digit and a symbol, and telling people otherwise is how they end up with
   * "P@ssw0rd". Length carries two thirds of the score.
   */
  const lengthScore = Math.min(1, (value.length - minimum) / (minimum * 2));
  const varietyScore = (variety(value) - 1) / 3;
  const score = lengthScore * 0.66 + varietyScore * 0.34;

  if (score >= 0.66) return { band: "strong", fill: 1, meetsMinimum: true };
  if (score >= 0.33) return { band: "fair", fill: 0.66, meetsMinimum: true };
  return { band: "weak", fill: 0.34, meetsMinimum: true };
}
