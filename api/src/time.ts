import { DIGEST_MINUTES_LOCAL } from "./plans.js";

/** Time-zone helpers. Every user has an IANA time zone; daily limits and the morning summary use it. */

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try { formatter(tz); return true; } catch { return false; }
}

/** Wall-clock parts of an instant in a time zone. */
export function localParts(d: Date, tz: string) {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(d)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { y: out.year, m: out.month, d: out.day, h: out.hour, mi: out.minute };
}

/** The local calendar day as YYYY-MM-DD. Used as the key for daily limits. */
export function localDay(d: Date, tz: string): string {
  const p = localParts(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Minutes after local midnight. */
export function localMinutes(d: Date, tz: string): number {
  const p = localParts(d, tz);
  return p.h * 60 + p.mi;
}

/** Offset of local time from UTC, in minutes, at that instant. */
function offsetMinutes(d: Date, tz: string): number {
  const p = localParts(d, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  return Math.round((asUtc - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant local midnight starts for the local day containing d. */
export function localDayStart(d: Date, tz: string): Date {
  const p = localParts(d, tz);
  const guess = Date.UTC(p.y, p.m - 1, p.d);
  const off1 = offsetMinutes(new Date(guess), tz);
  const start = guess - off1 * 60_000;
  const off2 = offsetMinutes(new Date(start), tz);
  return new Date(off2 === off1 ? start : guess - off2 * 60_000);
}

/** The 09:00 summary slot for today (local), if it has passed and was not sent yet. */
export function morningSlot(lastDigestAt: Date | null, now: Date, tz: string): Date | null {
  if (localMinutes(now, tz) < DIGEST_MINUTES_LOCAL) return null;
  const slot = new Date(localDayStart(now, tz).getTime() + DIGEST_MINUTES_LOCAL * 60_000);
  return !lastDigestAt || lastDigestAt < slot ? slot : null;
}

/** Yesterday in the user's time zone, as the half-open range [from, to). */
export function previousLocalDay(now: Date, tz: string): { from: Date; to: Date } {
  const to = localDayStart(now, tz);
  const from = localDayStart(new Date(to.getTime() - 12 * 3_600_000), tz);
  return { from, to };
}
