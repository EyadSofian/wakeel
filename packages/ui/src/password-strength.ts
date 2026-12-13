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
export type PasswordBand = "empty" | "tooShort" | "weak" | "fair" | "good" | "strong";

export interface PasswordAssessment {
  band: PasswordBand;
  /** How much of the bar to fill, 0 to 1. */
  fill: number;
  /** Whether the server's own rule is satisfied. The form's validation uses this, not the band. */
  meetsMinimum: boolean;
}

/**
 * Passwords people pick first, lower-cased. Short on purpose: it catches the obvious ones without
 * shipping a dictionary, and anything here is marked weak whatever its length or symbols.
 */
const COMMON = new Set([
  "password",
  "password1",
  "password123",
  "passw0rd",
  "p@ssw0rd",
  "p@ssword",
  "12345678",
  "123456789",
  "1234567890",
  "12341234",
  "11223344",
  "123123123",
  "87654321",
  "11111111",
  "00000000",
  "abcd1234",
  "abc12345",
  "qwerty123",
  "qwertyuiop",
  "1q2w3e4r",
  "1qaz2wsx",
  "qazwsxedc",
  "zaq12wsx",
  "asdfghjkl",
  "iloveyou",
  "admin123",
  "welcome1",
  "welcome123",
  "letmein1",
  "trustno1",
  "changeme",
  "football",
  "baseball",
  "sunshine",
  "princess",
  "superman",
  "monkey123",
  "dragon123",
  "master123",
  "wakeelk123",
]);

/**
 * Whether a value is a pattern rather than a password: one character repeated, a run of
 * consecutive letters or digits ("abcdefgh", "98765432"), a keyboard row, or one short chunk
 * repeated ("abcabcabc").
 */
function isPattern(value: string): boolean {
  const v = value.toLowerCase();
  if (/^(.)\1+$/.test(v)) return true;
  const codes = Array.from(v, (c) => c.charCodeAt(0));
  const steps = codes.slice(1).map((c, i) => c - (codes[i] ?? 0));
  if (steps.length > 0 && (steps.every((d) => d === 1) || steps.every((d) => d === -1))) return true;
  for (const row of ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890"]) if (row.includes(v)) return true;
  for (let size = 1; size <= v.length / 2; size++) {
    if (v.length % size === 0 && v.slice(0, size).repeat(v.length / size) === v) return true;
  }
  return false;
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
    return { band: "tooShort", fill: Math.max(0.08, value.length / minimum / 4), meetsMinimum: false };
  }

  // A common password or a pattern is weak however long or symbol-laden it looks.
  if (COMMON.has(value.toLowerCase()) || isPattern(value)) return { band: "weak", fill: 0.25, meetsMinimum: true };

  /*
   * Past the minimum, length matters more than variety: a long passphrase of plain words beats a
   * short one with a digit and a symbol, and telling people otherwise is how they end up with
   * "P@ssw0rd". Length carries two thirds of the score.
   */
  const lengthScore = Math.min(1, (value.length - minimum) / (minimum * 2));
  const varietyScore = (variety(value) - 1) / 3;
  const score = lengthScore * 0.66 + varietyScore * 0.34;

  if (score >= 0.75) return { band: "strong", fill: 1, meetsMinimum: true };
  if (score >= 0.5) return { band: "good", fill: 0.75, meetsMinimum: true };
  if (score >= 0.25) return { band: "fair", fill: 0.5, meetsMinimum: true };
  return { band: "weak", fill: 0.25, meetsMinimum: true };
}
