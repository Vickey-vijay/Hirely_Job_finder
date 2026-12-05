import type { Db } from "../db.js";
import { PLANS, type PlanId } from "../plans.js";
import { grantAccess, MoneyError } from "./money.js";
import { hashCode, LICENCE_RE, newLicenceCode } from "./codes.js";
import { csvCell, toCsv } from "./csv.js";

/**
 * Free launch licences. Rules:
 *  - up to 50 codes per batch, each with a label (who it was given to), shown once with a CSV download
 *  - stored as SHA-256 hashes; looked up by hash
 *  - redeem is one transaction: claim the code (UPDATE ... WHERE unused AND enabled AND not expired), insert
 *    the one-per-account row (UNIQUE on user_id), then the SAME grant function as paid orders (method free, amount 0)
 *  - wrong, used, expired and disabled codes all give the same answer: code_not_valid
 *  - AI credits per licence are capped at 50 (one Plus month); the global daily AI cap still applies
 *  - never asks for a card, never converts to paid, and a licence never shortens a paid plan (stacking rules)
 */

export const MAX_CODES_PER_BATCH = 50;
export const REDEEM_PER_HOUR = 5;

/**
 * Coupon defaults (Dec 2026): a coupon gives Plus for 30 days, with no AI credits, and can be redeemed for 14 days
 * from the day it is made. The admin form shows these, and the server fills them in when a field is left out.
 */
export const COUPON_DEFAULTS = { plan: "plus" as PlanId, days: 30, credits: 0, redeemDays: 14 } as const;

/** Turns the admin request body into the batch input, filling in the coupon defaults for anything left out. */
export function couponBatchInput(b: Record<string, unknown>, adminEmail: string, now = new Date()) {
  const blank = (v: unknown) => v === undefined || v === null || v === "";
  const redeemBy = blank(b.redeemBy) ? new Date(now.getTime() + COUPON_DEFAULTS.redeemDays * 86_400_000) : new Date(String(b.redeemBy));
  return {
    adminEmail,
    plan: (blank(b.plan) ? COUPON_DEFAULTS.plan : b.plan) as PlanId,
    days: blank(b.days) ? COUPON_DEFAULTS.days : Number(b.days),
    credits: blank(b.credits) ? COUPON_DEFAULTS.credits : Number(b.credits),
    redeemBy,
    labels: Array.isArray(b.labels) ? b.labels.filter((x): x is string => typeof x === "string") : [],
  };
}

export async function createBatch(db: Db, o: { adminEmail: string; plan: PlanId; days: number; credits: number; redeemBy: Date; labels: string[] }) {
  if (!Object.hasOwn(PLANS, o.plan)) throw new MoneyError("invalid_plan", 400);
  if (!Number.isInteger(o.days) || o.days < 1 || o.days > 365) throw new MoneyError("days_out_of_range", 400);
  if (!Number.isInteger(o.credits) || o.credits < 0 || o.credits > 50) throw new MoneyError("credits_out_of_range", 400);
  if (!(o.redeemBy.getTime() > Date.now())) throw new MoneyError("redeem_by_in_past", 400);
  if (o.labels.length < 1 || o.labels.length > MAX_CODES_PER_BATCH) throw new MoneyError("count_out_of_range", 400);
  const labels = o.labels.map((l) => String(l).replace(/[\u0000-\u001F]/g, " ").trim().slice(0, 80));
  return db.transaction(async (tx) => {
    const batch = (await tx.query<{ id: string }>(
      "insert into launch_batches (created_by, plan, days, credits, redeem_by, count) values ($1, $2, $3, $4, $5, $6) returning id",
      [o.adminEmail, o.plan, o.days, o.credits, o.redeemBy, labels.length]))[0];
    const codes: { code: string; label: string }[] = [];
    for (const label of labels) {
      const code = newLicenceCode();
      await tx.query(
        "insert into launch_codes (batch_id, code_hash, label, plan, days, credits, redeem_by) values ($1, $2, $3, $4, $5, $6, $7)",
        [batch.id, hashCode(code), label, o.plan, o.days, o.credits, o.redeemBy]);
      codes.push({ code, label });
    }
    await tx.query(
      "insert into admin_audit (admin_email, action, target, after_state) values ($1, 'licence_batch_created', $2, $3::jsonb)",
      [o.adminEmail, batch.id, JSON.stringify({ count: codes.length, plan: o.plan, days: o.days, credits: o.credits, redeemBy: o.redeemBy.toISOString() })]);
    const csv = toCsv(["code", "label", "plan", "days", "ai_credits", "redeem_by"],
      codes.map((c) => [c.code, c.label, o.plan, o.days, o.credits, o.redeemBy.toISOString()]));
    return { batchId: batch.id, codes, csv, warning: "These codes are shown once and are not stored in readable form. The CSV holds live codes: keep it private and give each code only to the named person." };
  });
}

/** Redeems a code for the signed-in person. Throws MoneyError with a generic code_not_valid for any bad code. */
export async function redeemCode(db: Db, userId: string, raw: string) {
  const recent = (await db.query<{ n: string }>("select count(*)::text as n from launch_attempts where user_id = $1 and created_at > now() - interval '1 hour'", [userId]))[0];
  if (Number(recent?.n ?? 0) >= REDEEM_PER_HOUR) throw new MoneyError("too_many_redeem_attempts", 429);
  await db.query("insert into launch_attempts (user_id) values ($1)", [userId]);

  const normal = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!LICENCE_RE.test(normal)) throw new MoneyError("code_not_valid", 400);

  return db.transaction(async (tx) => {
    // One licence per account. Checked first, so the answer does not depend on whether the code is valid.
    if ((await tx.query("select 1 from launch_redemptions where user_id = $1", [userId])).length) throw new MoneyError("one_licence_per_account", 409);

    const c = (await tx.query<{ id: string; plan: PlanId; days: number; credits: number }>(
      `update launch_codes set redeemed_by = $1, redeemed_at = now()
       where code_hash = $2 and redeemed_at is null and disabled = false and redeem_by > now()
       returning id, plan, days, credits`,
      [userId, hashCode(normal)]))[0];
    if (!c) throw new MoneyError("code_not_valid", 400);

    try {
      await tx.query("insert into launch_redemptions (user_id, code_id) values ($1, $2)", [userId, c.id]);
    } catch (e) {
      if (/duplicate key|unique/i.test(String((e as Error).message))) throw new MoneyError("one_licence_per_account", 409);
      throw e;
    }
    const granted = await grantAccess(tx, {
      userId, product: c.plan, method: "free", amountPaise: 0, reference: c.id, note: "Coupon",
      days: c.days, credits: c.credits, source: "licence", adminEmail: "system:licence", licenceCodeId: c.id,
    });
    return { plan: granted.plan, planName: granted.plan ? PLANS[granted.plan].name : null, endsAt: granted.periodEnd, credits: c.credits, text: `Free coupon access, ends ${granted.periodEnd ?? ""}` };
  });
}

/** Admin list: batches with used, unused and disabled counts, and each code's status (never the code itself). */
export async function listLicences(db: Db) {
  const batches = await db.query(`
    select b.id, b.created_by as "createdBy", b.plan, b.days, b.credits, b.redeem_by as "redeemBy", b.count, b.created_at as "createdAt",
      count(c.id) filter (where c.redeemed_at is not null)::int as used,
      count(c.id) filter (where c.redeemed_at is null and not c.disabled)::int as unused,
      count(c.id) filter (where c.disabled)::int as disabled
    from launch_batches b left join launch_codes c on c.batch_id = b.id
    group by b.id order by b.created_at desc limit 100`);
  const codes = await db.query(`
    select c.id, c.batch_id as "batchId", c.label, c.disabled, c.redeemed_at as "redeemedAt", u.email as "redeemedByEmail"
    from launch_codes c left join users u on u.id = c.redeemed_by
    order by c.created_at desc limit 500`);
  return { batches, codes };
}

export async function disableCode(db: Db, id: string, adminEmail: string) {
  const row = (await db.query<{ id: string; disabled: boolean }>("update launch_codes set disabled = true where id = $1 returning id, disabled", [id]))[0];
  if (!row) throw new MoneyError("code_not_found", 404);
  await db.query("insert into admin_audit (admin_email, action, target, after_state) values ($1, 'licence_disabled', $2, '{\"disabled\":true}'::jsonb)", [adminEmail, id]);
  return row;
}

export const licenceCsvCell = csvCell;
