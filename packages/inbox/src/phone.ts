/**
 * One phone normaliser for write, search and match (ADR-113 §5). A contact is matched to a channel
 * identity by exact E.164 only, so two spellings of one number must give one string.
 */

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_PERSIAN = "۰۱۲۳۴۵۶۷۸۹";

function asciiDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    const a = ARABIC_INDIC.indexOf(ch);
    const p = EASTERN_PERSIAN.indexOf(ch);
    out += a >= 0 ? String(a) : p >= 0 ? String(p) : ch;
  }
  return out;
}

/**
 * E.164 from what a person typed or a provider sent, or `null` when it cannot be a phone number.
 * `defaultCountryCode` (digits, no plus; Egypt is "20") turns a national number with a leading zero
 * into an international one; without it such a number is refused rather than guessed.
 */
export function normalisePhone(raw: string, defaultCountryCode?: string): string | null {
  const text = asciiDigits(raw.normalize("NFKC")).trim();
  if (text === "") return null;
  const hasPlus = text.startsWith("+");
  let digits = text.replace(/\D/g, "");
  if (digits === "") return null;
  if (!hasPlus && digits.startsWith("00")) digits = digits.slice(2);
  else if (!hasPlus && digits.startsWith("0")) {
    if (defaultCountryCode === undefined || !/^[1-9][0-9]{0,2}$/.test(defaultCountryCode)) return null;
    digits = defaultCountryCode + digits.slice(1);
  } else if (!hasPlus && defaultCountryCode !== undefined && digits.length <= 10 && /^[1-9]/.test(digits)) {
    // A bare national number without a trunk zero (a Gulf mobile typed as 5xxxxxxxx).
    digits = defaultCountryCode + digits;
  }
  if (!/^[1-9][0-9]{6,14}$/.test(digits)) return null;
  return `+${digits}`;
}
