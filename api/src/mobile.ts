/**
 * Mobile number. Collected once with consent, shown and edited in Profile, included in the data export, removed on
 * account deletion, and shown to the admin. It is never written to logs, error messages or analytics.
 *
 * Format: international, with a leading +, then the country code and digits only (E.164), 8 to 15 digits in all.
 * Spaces, dashes, dots and brackets are removed before the check, so "+91 98765-43210" is accepted.
 */
export const MOBILE_CONSENT_TEXT =
  "We use your mobile number to contact you about your account and, when they are ready, WhatsApp alerts. We never share it.";

const E164 = /^\+[1-9][0-9]{7,14}$/;

/** The normalised number, or null when it is not a valid international number. Never throws, never echoes the input. */
export function normaliseMobile(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 40) return null;
  const s = raw.replace(/[\s\-.()]/g, "");
  return E164.test(s) ? s : null;
}
