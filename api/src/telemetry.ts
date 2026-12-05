import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { Db } from "./db.js";
import { isRouteName } from "./launch/analytics.js";

/**
 * First-party telemetry. Rules (see migrations/010_telemetry.sql):
 *   - browser events: name from a fixed list, element as a short slug, route name from a fixed list. Never text,
 *     input values, ids, query strings or prompts.
 *   - the full IP address is written only to signin_log (admin view). Everything else gets the truncated IP.
 *   - user agents are reduced to a browser family and an OS family. The full string is never stored.
 *   - raw events are kept 90 days, then rolled into totals. Sign-in log 180 days. Active days 400 days.
 */

export const TELEMETRY_NAMES = ["page_view", "click", "ai_open", "plan_view", "signup_start"] as const;
export const MAX_EVENTS_PER_CALL = 20;
export const EL_RE = /^[a-z0-9_.-]{1,60}$/;
export const RAW_EVENT_DAYS = 90;
export const SIGNIN_LOG_DAYS = 180;
export const ACTIVE_DAY_KEEP_DAYS = 400;
export const AI_RAW_DAYS = 90;

export type TelemetryEvent = { name: (typeof TELEMETRY_NAMES)[number]; el: string | null; route: string };

/**
 * Keeps only valid events from a browser batch. Invalid names are dropped. Invalid or missing element slugs become
 * null (the event is still counted). Unknown route names become "other". Anything beyond MAX_EVENTS_PER_CALL is ignored.
 */
export function sanitiseEvents(raw: unknown): TelemetryEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: TelemetryEvent[] = [];
  for (const item of raw.slice(0, MAX_EVENTS_PER_CALL)) {
    if (!item || typeof item !== "object") continue;
    const n = (item as { n?: unknown }).n;
    if (typeof n !== "string" || !(TELEMETRY_NAMES as readonly string[]).includes(n)) continue;
    const p = (item as { p?: unknown }).p;
    const props = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    const el = typeof props.el === "string" && EL_RE.test(props.el) ? props.el : null;
    const route = isRouteName(props.route) ? props.route : "other";
    out.push({ name: n as TelemetryEvent["name"], el, route });
  }
  return out;
}

/** True when the browser asks for no tracking (DNT: 1 or Sec-GPC: 1). Nothing is recorded then. */
export const optedOut = (headers: { dnt?: string; gpc?: string }) => headers.dnt === "1" || headers.gpc === "1";

/** IPv4 keeps the first three octets (/24). IPv6 keeps the first three groups (/48). Anything else returns null. */
export function truncateIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  let s = ip.trim();
  if (s.toLowerCase().startsWith("::ffff:") && isIPv4(s.slice(7))) s = s.slice(7);
  if (isIPv4(s)) {
    const o = s.split(".");
    return `${o[0]}.${o[1]}.${o[2]}.0`;
  }
  if (isIPv6(s)) {
    const groups = expandIpv6(s);
    if (!groups) return null;
    return `${groups.slice(0, 3).map((g) => g.toString(16)).join(":")}::`;
  }
  return null;
}

/** Expands an IPv6 address to eight 16-bit numbers. Returns null if it cannot be read. */
function expandIpv6(addr: string): number[] | null {
  let head: string[];
  let tail: string[] = [];
  const dbl = addr.split("::");
  if (dbl.length > 2) return null;
  head = dbl[0] ? dbl[0].split(":") : [];
  if (dbl.length === 2) tail = dbl[1] ? dbl[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (dbl.length === 1 && head.length !== 8) return null;
  if (dbl.length === 2 && fill < 1) return null;
  const parts = [...head, ...Array(dbl.length === 2 ? fill : 0).fill("0"), ...tail];
  if (parts.length !== 8) return null;
  const nums = parts.map((p) => parseInt(p || "0", 16));
  return nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? nums : null;
}

/** Coarse browser and OS families from a user agent. The string itself is not kept. */
export function parseUserAgent(ua: string | undefined): { browser: string; os: string } {
  const s = ua ?? "";
  const browser = /Edg\//.test(s) ? "Edge"
    : /OPR\/|Opera/.test(s) ? "Opera"
    : /SamsungBrowser/.test(s) ? "Samsung Internet"
    : /Firefox\//.test(s) ? "Firefox"
    : /Chrome\//.test(s) ? "Chrome"
    : /Safari\//.test(s) ? "Safari"
    : "Other";
  const os = /Android/.test(s) ? "Android"
    : /iPhone|iPad|iOS/.test(s) ? "iOS"
    : /CrOS/.test(s) ? "ChromeOS"
    : /Windows/.test(s) ? "Windows"
    : /Macintosh|Mac OS X/.test(s) ? "macOS"
    : /Linux/.test(s) ? "Linux"
    : "Other";
  return { browser, os };
}

/** Keyed hash of an email, so failed sign-ins can be counted without storing the address. */
export const emailKey = (secret: string, email: string) => createHmac("sha256", secret).update(`signin:${email.trim().toLowerCase()}`).digest("hex");

/** IST day for a timestamp (YYYY-MM-DD). Activity and daily totals use this, like the rest of the app. */
export function istDay(d: Date = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export type SignInRecord = {
  outcome: "success" | "failure"; method: "google" | "email"; reason?: string;
  userId?: string | null; email?: string | null; ip?: string | null; userAgent?: string | undefined;
};

/** Writes one sign-in attempt to the security log. Never throws: logging must not block sign-in. */
export async function recordSignIn(db: Db, secret: string, o: SignInRecord): Promise<void> {
  try {
    const ua = parseUserAgent(o.userAgent);
    const reason = (o.reason ?? "").replace(/[^a-z_]/g, "").slice(0, 40);
    await db.query(
      `insert into signin_log (outcome, method, reason, user_id, email_key, ip, ip_prefix, browser, os) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [o.outcome, o.method, reason, o.userId ?? null, o.email ? emailKey(secret, o.email) : null, o.ip ?? null, truncateIp(o.ip), ua.browser, ua.os]);
  } catch (e) {
    console.error("sign-in log write failed:", (e as Error).message);
  }
}

/** Failed sign-ins for this email or from this address in the last window. Used for the brute-force lockout. */
export async function recentFailures(db: Db, secret: string, o: { email?: string; ip?: string | null }, minutes: number): Promise<{ byEmail: number; byIp: number }> {
  const key = o.email ? emailKey(secret, o.email) : null;
  const rows = await db.query<{ by_email: string; by_ip: string }>(
    `select count(*) filter (where $2::text is not null and email_key = $2)::text as by_email,
            count(*) filter (where $3::text is not null and ip = $3)::text as by_ip
     from signin_log where outcome = 'failure' and created_at > now() - make_interval(mins => $1)`,
    [minutes, key, o.ip ?? null]);
  return { byEmail: Number(rows[0]?.by_email ?? 0), byIp: Number(rows[0]?.by_ip ?? 0) };
}

/** Writes sign-in events for a signed-in person and marks the day as an active day. Nothing when analytics are off. */
export async function recordTelemetry(db: Db, o: { userId: string | null; events: TelemetryEvent[]; now?: Date }): Promise<number> {
  if (o.events.length === 0) return 0;
  let userId = o.userId;
  if (userId) {
    const off = await db.query<{ analytics_off: boolean }>("select analytics_off from users where id = $1", [userId]);
    if (!off[0] || off[0].analytics_off) return 0;
  }
  const params: unknown[] = [];
  const rows = o.events.map((e, i) => {
    const b = i * 5;
    params.push(userId, e.name, e.el, e.route, "browser");
    return `($${b + 1}::uuid, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
  });
  await db.query(`insert into telemetry_events (user_id, name, el, route, source) values ${rows.join(",")}`, params);
  if (userId) {
    await db.query("insert into user_activity_days (user_id, day) values ($1, $2::date) on conflict do nothing", [userId, istDay(o.now)]);
  }
  return o.events.length;
}

/**
 * Rolls old rows into totals and deletes them. Runs once a day from the retention timer. Each step is one statement.
 * Returns how many rows moved, for the log.
 */
export async function runTelemetryRetention(db: Db): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const count = async (label: string, sql: string, params: unknown[] = []) => {
    const r = await db.query<{ n: string }>(`with d as (${sql}) select count(*)::text as n from d`, params);
    counts[label] = Number(r[0]?.n ?? 0);
  };
  await count("telemetry_rolled",
    `insert into telemetry_daily (day, name, el, route, signed_in, events)
       select (created_at at time zone 'Asia/Kolkata')::date, name, coalesce(el, ''), route, user_id is not null, count(*)
       from telemetry_events where created_at < now() - make_interval(days => $1)
       group by 1, 2, 3, 4, 5
     on conflict (day, name, el, route, signed_in) do update set events = telemetry_daily.events + excluded.events
     returning 1`, [RAW_EVENT_DAYS]);
  await db.query("delete from telemetry_events where created_at < now() - make_interval(days => $1)", [RAW_EVENT_DAYS]);

  await count("ai_rolled",
    `insert into telemetry_ai_daily (day, user_id, feature, calls, tokens_in, tokens_out, cost_paise)
       select (created_at at time zone 'Asia/Kolkata')::date, user_id, feature, count(*)::int, sum(tokens_in), sum(tokens_out), sum(est_cost_paise)
       from ai_ledger where status = 'committed' and created_at < now() - make_interval(days => $1)
       group by 1, 2, 3
     on conflict (day, user_id, feature) do update set calls = telemetry_ai_daily.calls + excluded.calls,
       tokens_in = telemetry_ai_daily.tokens_in + excluded.tokens_in, tokens_out = telemetry_ai_daily.tokens_out + excluded.tokens_out,
       cost_paise = telemetry_ai_daily.cost_paise + excluded.cost_paise
     returning 1`, [AI_RAW_DAYS]);
  await db.query("delete from ai_ledger where status <> 'reserved' and created_at < now() - make_interval(days => $1)", [AI_RAW_DAYS]);

  await count("signin_log", "delete from signin_log where created_at < now() - make_interval(days => $1) returning 1", [SIGNIN_LOG_DAYS]);
  await count("active_days", "delete from user_activity_days where day < (now() at time zone 'Asia/Kolkata')::date - $1::int returning 1", [ACTIVE_DAY_KEEP_DAYS]);
  return counts;
}


/** Runs the telemetry rollup at startup and then once a day. Returns the stop function for shutdown. */
export function startTelemetryRetention(db: Db, log: (msg: string) => void = console.log): () => void {
  const tick = () => {
    runTelemetryRetention(db)
      .then((c) => log(`telemetry retention: ${JSON.stringify(c)}`))
      .catch((e) => console.error("telemetry retention failed:", (e as Error).message));
  };
  tick();
  const timer = setInterval(tick, 24 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
