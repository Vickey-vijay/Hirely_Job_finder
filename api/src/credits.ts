import type { Db } from "./db.js";
import { AI_CEILING_BASE_RS, AI_CEILING_PER_USER_RS, BASIC_TRIAL_CREDITS, BASIC_TRIAL_DAYS, CREDIT_PACK, PLUS_MONTH_CREDITS } from "./plans.js";

/**
 * AI credits. Concurrency rule: nothing is ever read and then written blindly. Every change to a grant is a
 * conditional update on that one row (used + n <= amount), and the table has a CHECK on it as well, so two
 * parallel requests cannot both spend the last credit. A failed allocation gives back what it took.
 */

export type Allocation = { grantId: string; credits: number };
export type SubForCredits = { id: string; user_id: string; plan: string; status: string; current_period_start: Date | null; current_period_end: Date | null };

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Grants credits for a plan that has just become active: Basic once (trial), Plus once per billing month. */
export async function grantPlanCredits(db: Db, sub: SubForCredits): Promise<void> {
  if (sub.status !== "active") return;
  if (sub.plan === "basic") {
    await db.query(
      "insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'trial', $2, now() + make_interval(days => $3), 'trial') on conflict do nothing",
      [sub.user_id, BASIC_TRIAL_CREDITS, BASIC_TRIAL_DAYS]);
  } else if (sub.plan === "plus") {
    const start = sub.current_period_start ?? new Date();
    const end = sub.current_period_end ?? addDays(start, 30);
    await db.query(
      "insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'plus_month', $2, $3, $4) on conflict do nothing",
      [sub.user_id, PLUS_MONTH_CREDITS, end, `${sub.id}:${start.toISOString()}`]);
  }
}

/**
 * A credit pack order was paid (browser confirmation or webhook, whichever is first; the second is a no-op).
 * Returns false when the reference is not a pack order, so the caller can treat it as something else.
 * Order: grant first, then mark paid. A crash between the two is repaired by the retry, because the grant is idempotent.
 */
export async function markPackPaid(db: Db, providerRef: string, pay: { id: string; amountPaise: number } | null): Promise<boolean> {
  const order = (await db.query<{ user_id: string; status: string; amount_paise: number }>(
    "select user_id, status, amount_paise from credit_orders where provider_ref = $1", [providerRef]))[0];
  if (!order) return false;
  if (pay) {
    await db.query("insert into payments (user_id, provider_payment_id, amount_paise, status) values ($1,$2,$3,'captured') on conflict (provider_payment_id) do nothing",
      [order.user_id, pay.id, pay.amountPaise]);
  }
  const granted = await db.query<{ id: string }>(
    "insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', $2, now() + make_interval(days => $3), $4) on conflict do nothing returning id",
    [order.user_id, CREDIT_PACK.credits, CREDIT_PACK.validDays, providerRef]);
  if (granted.length) {
    // Buying again moves every pack credit still left to the new 90-day date.
    await db.query(
      "update credit_grants set expires_at = (select expires_at from credit_grants where id = $2) where user_id = $1 and source = 'pack' and order_id <> $3 and used < amount and expires_at > now()",
      [order.user_id, granted[0].id, providerRef]);
  }
  await db.query("update credit_orders set status = 'paid', paid_at = coalesce(paid_at, now()) where provider_ref = $1", [providerRef]);
  return true;
}

/** Credits left in pack grants that have not expired. */
export async function packBalance(db: Db, userId: string): Promise<number> {
  const r = await db.query<{ n: string }>("select coalesce(sum(amount - used), 0)::text as n from credit_grants where user_id = $1 and source = 'pack' and expires_at > now()", [userId]);
  return Number(r[0]?.n ?? 0);
}

/** Credits that can be spent right now, soonest expiry first. */
export async function balance(db: Db, userId: string): Promise<number> {
  const r = await db.query<{ n: string }>("select coalesce(sum(amount - used), 0)::text as n from credit_grants where user_id = $1 and expires_at > now()", [userId]);
  return Number(r[0]?.n ?? 0);
}

/**
 * Reserves `need` credits, soonest-expiring grants first. Returns the allocations, or null when there are not enough
 * (in which case nothing stays reserved).
 */
export async function allocate(db: Db, userId: string, need: number): Promise<Allocation[] | null> {
  const taken: Allocation[] = [];
  let remaining = need;
  for (let attempt = 0; attempt < 6 && remaining > 0; attempt++) {
    const grants = await db.query<{ id: string; amount: number; used: number }>(
      "select id, amount, used from credit_grants where user_id = $1 and expires_at > now() and used < amount order by expires_at asc, granted_at asc, id asc", [userId]);
    const free = grants.reduce((s, g) => s + (g.amount - g.used), 0);
    if (free < remaining) break;
    let lostRace = false;
    for (const g of grants) {
      if (remaining <= 0) break;
      const take = Math.min(g.amount - g.used, remaining);
      if (take <= 0) continue;
      const ok = await db.query<{ id: string }>("update credit_grants set used = used + $2 where id = $1 and used + $2 <= amount returning id", [g.id, take]);
      if (ok.length) { taken.push({ grantId: g.id, credits: take }); remaining -= take; }
      else lostRace = true; // another request changed this grant; re-read and try again
    }
    if (!lostRace) break;
  }
  if (remaining > 0) {
    await release(db, taken);
    return null;
  }
  return taken;
}

/** Gives reserved credits back. */
export async function release(db: Db, allocs: Allocation[]): Promise<void> {
  for (const a of allocs) await db.query("update credit_grants set used = used - $2 where id = $1 and used - $2 >= 0", [a.grantId, a.credits]);
}

/** Global monthly AI ceiling: Rs 40 per user with active AI credits, plus Rs 500. Returned in paise. */
export async function ceilingPaise(db: Db): Promise<number> {
  const r = await db.query<{ n: string }>("select count(distinct user_id)::text as n from credit_grants where expires_at > now() and used < amount");
  return (AI_CEILING_BASE_RS + AI_CEILING_PER_USER_RS * Number(r[0]?.n ?? 0)) * 100;
}

/** Reserves worst-case spend against this month's ceiling in one conditional update. False = ceiling hit. */
export async function reserveBudget(db: Db, month: string, paise: number, ceiling: number): Promise<boolean> {
  await db.query("insert into ai_budget (month, spent_paise) values ($1, 0) on conflict do nothing", [month]);
  const r = await db.query<{ month: string }>(
    "update ai_budget set spent_paise = spent_paise + $2 where month = $1 and spent_paise + $2 <= $3 returning month", [month, paise, ceiling]);
  return r.length > 0;
}

export async function adjustBudget(db: Db, month: string, deltaPaise: number): Promise<void> {
  await db.query("update ai_budget set spent_paise = greatest(0, spent_paise + $2) where month = $1", [month, deltaPaise]);
}

/** What the person sees: each grant with used and remaining, the total, and the nearest expiry of credits they can spend. */
export async function summary(db: Db, userId: string) {
  const grants = await db.query<{ id: string; source: string; amount: number; used: number; granted_at: Date; expires_at: Date }>(
    `select id, source, amount, used, granted_at, expires_at from credit_grants
     where user_id = $1 and (expires_at > now() or used > 0) order by expires_at asc, granted_at asc`, [userId]);
  const live = grants.filter((g) => new Date(g.expires_at).getTime() > Date.now());
  const remaining = live.reduce((s, g) => s + (g.amount - g.used), 0);
  const withCredits = live.filter((g) => g.amount - g.used > 0);
  const nearest = withCredits[0]?.expires_at ?? null;
  return {
    remaining,
    used: live.reduce((s, g) => s + g.used, 0),
    granted: live.reduce((s, g) => s + g.amount, 0),
    nearestExpiry: nearest,
    packBalance: await packBalance(db, userId),
    packCap: CREDIT_PACK.maxBalance,
    grants: grants.map((g) => ({
      id: g.id, source: g.source, amount: g.amount, used: g.used, remaining: new Date(g.expires_at).getTime() > Date.now() ? g.amount - g.used : 0,
      grantedAt: g.granted_at, expiresAt: g.expires_at,
    })),
  };
}
