import type { Db } from "../db.js";
import { localDay } from "../time.js";

/**
 * First-party analytics. What is recorded, and nothing else:
 *   - server-side events: user id, event name, and small whitelisted properties (no free text)
 *   - signed-out visitors: a count per route name per day (IST). No identifier, no cookie, no storage.
 * Never recorded: IP address, user agent, URLs or query strings, free text.
 * Off when: Do Not Track or Sec-GPC is sent by the browser (browser-initiated events only), or the person has
 * switched usage analytics off in Settings. Retention: 180 days (see runRetention).
 * Product data (saved, applied, not for me) is stored as product data, not analytics, and is not switchable here.
 */

export const EVENT_NAMES = [
  "signup", "onboarding_complete", "plan_granted", "licence_redeemed", "ai_used",
  "job_saved", "job_applied", "job_not_for_me", "apply_link_click", "whatsapp_pay_click", "page_view",
] as const;

/** Events the browser may send. Everything else is recorded by the server only. */
export const BROWSER_EVENTS = ["page_view", "apply_link_click", "whatsapp_pay_click"] as const;

export const ROUTE_NAMES = [
  "home", "dashboard", "matches", "profile", "saved", "plans", "settings", "account", "admin", "receipts",
  "intake", "ai", "licence", "feedback", "privacy", "terms", "contact", "refunds", "other",
] as const;

const FEATURES = ["resume_check", "tailor", "best_jobs", "chat"] as const;
const PLANS = ["basic", "plus", "pack"] as const;
const METHODS = ["upi", "bank", "free"] as const;

/** The only property keys kept, each with the values it may hold. */
const PROP_VALUES: Record<string, readonly string[]> = {
  route: ROUTE_NAMES, feature: FEATURES, plan: PLANS, method: METHODS,
};

export const isEventName = (v: unknown): v is (typeof EVENT_NAMES)[number] => typeof v === "string" && (EVENT_NAMES as readonly string[]).includes(v);
export const isRouteName = (v: unknown): v is (typeof ROUTE_NAMES)[number] => typeof v === "string" && (ROUTE_NAMES as readonly string[]).includes(v);

/** Keeps only whitelisted keys with whitelisted values. Anything else is dropped silently. */
export function cleanProps(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, allowed] of Object.entries(PROP_VALUES)) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && allowed.includes(v)) out[k] = v;
  }
  return out;
}

/** True when the browser asks not to be tracked (DNT: 1 or Sec-GPC: 1). */
export function optedOutByBrowser(headers: { dnt?: string; gpc?: string }): boolean {
  return headers.dnt === "1" || headers.gpc === "1";
}

/**
 * Records one event for a signed-in person. Checked in the same statement: nothing is written when the
 * person has switched analytics off. Returns whether a row was written.
 */
export async function recordEvent(db: Db, userId: string, name: string, props: Record<string, string> = {}): Promise<boolean> {
  if (!isEventName(name)) return false;
  const rows = await db.query<{ id: string }>(
    `insert into analytics_events (user_id, name, props)
     select $1::uuid, $2, $3::jsonb where not exists (select 1 from users where id = $1::uuid and analytics_off)
     returning id`,
    [userId, name, JSON.stringify(cleanProps(props))]);
  return rows.length > 0;
}

/** Records an event at most once per person (for example the first sign-up or onboarding). */
export async function recordOnce(db: Db, userId: string, name: string, props: Record<string, string> = {}): Promise<boolean> {
  if (!isEventName(name)) return false;
  const rows = await db.query<{ id: string }>(
    `insert into analytics_events (user_id, name, props)
     select $1::uuid, $2, $3::jsonb
     where not exists (select 1 from users where id = $1::uuid and analytics_off)
       and not exists (select 1 from analytics_events where user_id = $1::uuid and name = $2)
     returning id`,
    [userId, name, JSON.stringify(cleanProps(props))]);
  return rows.length > 0;
}

/** Signed-out page view: a daily count per route name (IST). Nothing identifies the visitor. */
export async function recordRouteView(db: Db, route: string, now = new Date()): Promise<void> {
  if (!isRouteName(route)) return;
  await db.query(
    `insert into route_views (day, route, views) values ($1::date, $2, 1)
     on conflict (day, route) do update set views = route_views.views + 1`,
    [localDay(now, "Asia/Kolkata"), route]);
}

export const RETENTION_DAYS = 180;

/**
 * Daily cleanup of old rows. Payment ledger rows and order codes that were used are never touched here.
 * Expired and unused order codes are removed after 90 days (they hold no money).
 */
export async function runRetention(db: Db): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const run = async (label: string, sql: string) => {
    const rows = await db.query<{ n: string }>(`with d as (${sql} returning 1) select count(*)::text as n from d`);
    counts[label] = Number(rows[0]?.n ?? 0);
  };
  await run("analytics_events", `delete from analytics_events where created_at < now() - interval '${RETENTION_DAYS} days'`);
  await run("route_views", `delete from route_views where day < (now() at time zone 'Asia/Kolkata')::date - ${RETENTION_DAYS}`);
  await run("error_events", `delete from error_events where created_at < now() - interval '30 days'`);
  await run("launch_attempts", `delete from launch_attempts where created_at < now() - interval '2 days'`);
  await run("email_challenges", `delete from email_challenges where created_at < now() - interval '2 days'`);
  await run("pay_orders", `delete from pay_orders where used_at is null and created_at < now() - interval '90 days'`);
  return counts;
}

/** Runs the cleanup at startup and then once a day. One in-process timer, no cron service. */
export function startRetention(db: Db, log: (msg: string) => void = console.log): () => void {
  const tick = () => { runRetention(db).then((c) => log(`retention: ${JSON.stringify(c)}`)).catch((e) => console.error("retention failed:", (e as Error).message)); };
  tick();
  const timer = setInterval(tick, 24 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
