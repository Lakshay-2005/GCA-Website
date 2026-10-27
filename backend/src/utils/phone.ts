/**
 * Normalizes a stored phone number to E.164 ("+919800000001"). Returns null
 * when the value cannot be a valid destination, so callers record the
 * delivery as failed rather than sending to a malformed number.
 */
export function normalizePhone(raw: string | null | undefined, defaultCountryCode = "91"): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  let e164: string;
  if (hasPlus) e164 = `+${digits}`;
  else if (digits.startsWith("00")) e164 = `+${digits.slice(2)}`;
  else if (digits.length === 10) e164 = `+${defaultCountryCode}${digits}`;
  else if (digits.length === 11 && digits.startsWith("0")) e164 = `+${defaultCountryCode}${digits.slice(1)}`;
  else e164 = `+${digits}`;

  // E.164: up to 15 digits, no leading zero after "+".
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

/** "+919800000001" → "+91******0001". Used in every API response and log line. */
export function maskDestination(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.includes("@")) {
    const [user, domain] = value.split("@");
    return `${(user ?? "").slice(0, 1)}***@${domain ?? ""}`;
  }
  if (value.length <= 6) return "***";
  return `${value.slice(0, 3)}${"*".repeat(Math.max(0, value.length - 7))}${value.slice(-4)}`;
}
