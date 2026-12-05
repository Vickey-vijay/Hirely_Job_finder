import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { LIVE_SQL } from "../billing.js";
import { grantPlanCredits, packBalance } from "../credits.js";
import { CREDIT_PACK, PLANS, planRank, type PlanId } from "../plans.js";
import { localDay } from "../time.js";
import { recordEvent } from "./analytics.js";
import { B32, newOrderCode, normaliseCode } from "./codes.js";

/**
 * Manual payments (WhatsApp + UPI or bank) and free launch licences share ONE grant function, so every rule
 * lives in one place:
 *   - the reference (UPI UTR, bank reference) is required for upi and bank, normalised, and unique
 *   - the amount must equal the server price list, or a note explains the difference
 *   - a grant on an active plan extends from the current expiry (stacking); the better plan of the stack applies
 *   - manual and licence plans never auto-renew, and end by themselves (LIVE_SQL)
 *   - every change is a ROW in payment_ledger (append-only): grant, revoke, refund. Nothing is edited.
 *   - a refund is a separate ledger row, and it revokes at the same time. A revoke alone is not a refund.
 */

export class MoneyError extends Error {
  constructor(public code: string, public status: number) { super(code); }
}

export type Product = PlanId | "pack";
export type Method = "upi" | "bank" | "free";

export const PRICE_PAISE: Record<Product, number> = { basic: PLANS.basic.pricePaise, plus: PLANS.plus.pricePaise, pack: CREDIT_PACK.pricePaise };
export const PRODUCT_NAME: Record<Product, string> = { basic: "Get Me Deployed Basic", plus: "Get Me Deployed Plus", pack: CREDIT_PACK.name };
/** Order code after normalising: GMD plus six symbols from the code alphabet. */
const ORDER_RE = new RegExp(`^GMD[${B32}]{6}$`);
export const REFUND_WINDOW_DAYS = 7;
export const MAX_PLAN_DAYS = 365;

/** Rupees as shown to people: "Rs 99, no extra charges". */
export const priceText = (paise: number) => `Rs ${Math.round(paise / 100)}, no extra charges`;

export const REFUND_POLICY = [
  "Full refund within 7 days if no AI credits have been used. Used AI credits are not refundable.",
  "Refunds go back only to the same UPI ID or bank account the payment came from, within 7 working days.",
  "Email the grievance contact on the receipt to ask. We reply within 48 hours and resolve within one month.",
].join(" ");
export const refundPolicyText = REFUND_POLICY;

const isUnique = (e: unknown) => {
  const c = (e as { code?: string })?.code;
  return c === "23505" || /duplicate key|unique constraint/i.test(String((e as Error)?.message ?? ""));
};

export function normaliseReference(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toUpperCase().replace(/\s+/g, "") : "";
}

/** Reference rules by method. UPI UTR is 12 digits. Bank references vary, so they are checked loosely. */
export function checkReference(method: Method, norm: string): string | null {
  if (method === "upi") return /^\d{12}$/.test(norm) ? null : "upi_reference_must_be_12_digits";
  if (method === "bank") return /^[A-Z0-9\-\/]{6,30}$/.test(norm) ? null : "bank_reference_invalid";
  return norm === "" || /^[A-Z0-9-]{4,64}$/.test(norm) ? null : "reference_invalid";
}

export const addWorkingDays = (from: Date, n: number) => {
  const d = new Date(from);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
};

export type GrantInput = {
  userId: string;
  product: Product;
  method: Method;
  amountPaise: number;
  reference?: string | null;
  orderCode?: string | null;
  note?: string;
  days?: number;
  /** null = the plan's normal AI allowance (paid). A number = licence allowance, 0 to 50 (free licences). */
  credits?: number | null;
  source: "admin" | "order" | "licence";
  adminEmail: string;
  licenceCodeId?: string;
};

export type GrantResult = { ledgerId: string; receiptNumber: number; plan: PlanId | null; periodEnd: string | null; pack: boolean; credits: number };

type UserRow = { id: string; email: string };
type SubRowLite = { id: string; plan: PlanId; provider: string; cancel_at_period_end: boolean; current_period_end: Date | null; current_period_start: Date | null };

/**
 * The only way money turns into access. Runs in ONE transaction: a failure leaves no ledger row,
 * no subscription and no credits behind. Safe to call inside an outer transaction (nested calls join it).
 */
export async function grantAccess(db: Db, input: GrantInput, now = new Date()): Promise<GrantResult> {
  const method = input.method;
  const reference = normaliseReference(input.reference ?? "");
  const refErr = checkReference(method, reference);
  if (refErr) throw new MoneyError(refErr, 400);
  if (input.product !== "pack" && !Object.hasOwn(PLANS, input.product)) throw new MoneyError("invalid_product", 400);
  if (method === "free" && input.amountPaise !== 0) throw new MoneyError("free_must_be_zero", 400);
  if (method !== "free" && (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0)) throw new MoneyError("amount_required", 400);
  const note = (input.note ?? "").trim().slice(0, 300);
  const days = input.product === "pack" ? 0 : Math.round(input.days ?? 30);
  if (input.product !== "pack" && (days < 1 || days > MAX_PLAN_DAYS)) throw new MoneyError("days_out_of_range", 400);
  if (input.credits !== undefined && input.credits !== null && (!Number.isInteger(input.credits) || input.credits < 0 || input.credits > 50)) throw new MoneyError("credits_out_of_range", 400);
  const orderCode = input.orderCode ? normaliseCode(input.orderCode) : null;
  if (orderCode !== null && !ORDER_RE.test(orderCode)) throw new MoneyError("order_code_invalid", 400);

  return db.transaction(async (tx) => {
    const user = (await tx.query<UserRow>("select id, email from users where id = $1 for update", [input.userId]))[0];
    if (!user) throw new MoneyError("user_not_found", 404);

    // Order code: must belong to this account, be unused, and match the product.
    let expected = PRICE_PAISE[input.product];
    if (orderCode) {
      const order = (await tx.query<{ user_id: string; product: string; amount_paise: number; used_at: Date | null }>(
        "select user_id, product, amount_paise, used_at from pay_orders where code = $1 for update", [`GMD-${orderCode.slice(3)}`]))[0];
      if (!order || order.user_id !== input.userId) throw new MoneyError("order_code_not_found", 404);
      if (order.used_at) throw new MoneyError("order_code_used", 409);
      if (order.product !== input.product) throw new MoneyError("order_product_mismatch", 400);
      expected = order.amount_paise;
    }

    // Price rule: the server list price is the authority. A different amount needs a note.
    if (method !== "free" && input.amountPaise !== expected && note === "") throw new MoneyError("price_note_required", 400);

    // India only for paid methods. Foreign money into a personal account raises FEMA and purpose-code questions.
    if (method !== "free") {
      const home = (await tx.query<{ home_country: string | null }>("select home_country from profiles where user_id = $1", [input.userId]))[0];
      if (home?.home_country !== "IN") throw new MoneyError("india_only", 422);
    }

    // Pack balance ceiling, as on the card checkout.
    if (input.product === "pack" && (await packBalance(tx, input.userId)) + CREDIT_PACK.credits > CREDIT_PACK.maxBalance) {
      throw new MoneyError("pack_balance_limit", 409);
    }

    const live = (await tx.query<SubRowLite>(`select id, plan, provider, cancel_at_period_end, current_period_end, current_period_start from subscriptions where user_id = $1 and ${LIVE_SQL} order by current_period_end desc limit 1`, [input.userId]))[0];
    // An AI credit pack is an add-on: it needs an active Basic or Plus plan (the UI and the order route check it too).
    if (input.product === "pack" && !live) throw new MoneyError("pack_needs_plan", 409);
    if (input.product !== "pack" && live?.provider === "razorpay_subscription" && !live.cancel_at_period_end) {
      throw new MoneyError("auto_renewing_plan_active", 409);
    }

    // Stacking: extend from the current expiry. The better of the two plans applies for the whole stack.
    let start: Date | null = null;
    let end: Date | null = null;
    let effective: PlanId | null = null;
    if (input.product !== "pack") {
      const plan = input.product as PlanId;
      const base = live?.current_period_end && live.current_period_end > now ? new Date(live.current_period_end) : now;
      start = base;
      end = new Date(base.getTime() + days * 86_400_000);
      effective = live && live.current_period_end && live.current_period_end > now && planRank(live.plan) > planRank(plan) ? live.plan : plan;
    }

    const credits = input.credits ?? null;
    const provider = input.source === "licence" ? "launch" : "manual";
    const accountEmail = user.email;
    const beforeState = { plan: live?.plan ?? null, periodEnd: live?.current_period_end ?? null };
    const afterState = { plan: effective, periodEnd: end, pack: input.product === "pack", credits };
    let row: { id: string; seq: string };
    try {
      row = (await tx.query<{ id: string; seq: string }>(
        `insert into payment_ledger (kind, user_id, account_email, product, effective_plan, days, method, amount_paise, reference, reference_norm,
           order_code, note, admin_email, period_end, before_state, after_state)
         values ('grant', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb) returning id, seq::text as seq`,
        [input.userId, accountEmail, input.product === "pack" ? "pack" : input.source === "licence" ? "licence" : input.product,
          effective, days || null, method, input.amountPaise, reference || null, reference || null, orderCode ? `GMD-${orderCode.slice(3)}` : null,
          note || (input.source === "licence" ? "Coupon" : ""), input.adminEmail, end, JSON.stringify(beforeState), JSON.stringify(afterState)]))[0];
    } catch (e) {
      if (isUnique(e)) throw new MoneyError("duplicate_reference", 409);
      throw e;
    }
    const ledgerId = row.id;

    if (orderCode) {
      const used = await tx.query<{ code: string }>("update pay_orders set used_at = now(), used_ledger_id = $2 where code = $1 and used_at is null returning code", [`GMD-${orderCode.slice(3)}`, ledgerId]);
      if (!used.length) throw new MoneyError("order_code_used", 409);
    }

    if (input.product === "pack") {
      await tx.query(
        "insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', $2, now() + make_interval(days => $3), $4) on conflict do nothing",
        [input.userId, CREDIT_PACK.credits, CREDIT_PACK.validDays, `ledger:${ledgerId}`]);
      // Like the card checkout: buying again moves pack credits still left to the new 90-day date.
      await tx.query(
        "update credit_grants set expires_at = (select expires_at from credit_grants where order_id = $2 and user_id = $1 and source = 'pack') where user_id = $1 and source = 'pack' and order_id <> $2 and used < amount and expires_at > now()",
        [input.userId, `ledger:${ledgerId}`]);
    }

    if (effective && start && end) {
      const sub = (await tx.query<{ id: string }>(
        `insert into subscriptions (user_id, plan, provider, provider_ref, status, current_period_start, current_period_end)
         values ($1, $2, $3, $4, 'active', $5, $6) returning id`,
        [input.userId, effective, provider, `${provider}:${ledgerId}`, start, end]))[0];
      if (credits === null) {
        // Paid or admin grant: the plan's normal AI allowance (Basic trial once, Plus 50 a month).
        await grantPlanCredits(tx, { id: sub.id, user_id: input.userId, plan: effective, status: "active", current_period_start: start, current_period_end: end });
      } else if (credits > 0) {
        // Licence: a fixed allowance that ends with the licence, never more than one Plus month (50).
        await tx.query(
          "insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'launch', $2, $3, $4) on conflict do nothing",
          [input.userId, credits, end, `ledger:${ledgerId}`]);
      }
    }

    await recordEvent(tx, input.userId, input.source === "licence" ? "licence_redeemed" : "plan_granted", { plan: effective ?? "pack", method });
    const receipt = Number(row.seq);
    return { ledgerId, receiptNumber: receipt, plan: effective, periodEnd: end ? end.toISOString() : null, pack: input.product === "pack", credits: credits ?? (input.product === "pack" ? CREDIT_PACK.credits : 0) };
  });
}

/** Stops the access a grant gave: its plan row and its own credits. Credits are expired, not deleted. */
async function withdrawGrant(tx: Db, grant: { id: string; user_id: string | null }, reason: string) {
  const subs = await tx.query<{ id: string; plan: string }>(
    "update subscriptions set status = 'cancelled', cancel_reason = $2, updated_at = now() where provider_ref in ($1, $3) and status = 'active' returning id, plan",
    [`manual:${grant.id}`, reason, `launch:${grant.id}`]);
  if (grant.user_id) {
    // Plus-month credits are keyed "<subscription id>:<period start>", so match that prefix too.
    const prefixes = subs.map((s) => `${s.id}:%`);
    await tx.query(
      `update credit_grants set expires_at = least(expires_at, now())
       where user_id = $1 and expires_at > now() and (order_id = $2 or order_id like any($3::text[]))`,
      [grant.user_id, `ledger:${grant.id}`, prefixes]);
    // Basic trial credits are keyed 'trial' (one per person, not per subscription), so the match above misses them.
    // Revoking a Basic plan ends them, unless the person still has another live Basic plan.
    if (subs.some((s) => s.plan === "basic")) {
      const stillBasic = await tx.query(
        "select 1 from subscriptions where user_id = $1 and plan = 'basic' and status = 'active' and current_period_end > now() limit 1", [grant.user_id]);
      if (!stillBasic.length) {
        await tx.query(
          "update credit_grants set expires_at = least(expires_at, now()) where user_id = $1 and source = 'trial' and expires_at > now()", [grant.user_id]);
      }
    }
  }
}

type LedgerGrant = { id: string; kind: string; user_id: string | null; account_email: string | null; product: string | null; method: string; amount_paise: number; created_at: Date; effective_plan: string | null };

/** Revokes a manual or licence plan at once. This is NOT a refund: no money goes back, and the revoke is logged. */
export async function revokeGrant(db: Db, grantId: string, o: { adminEmail: string; reason: string }) {
  return db.transaction(async (tx) => {
    const g = (await tx.query<LedgerGrant>("select * from payment_ledger where id = $1 and kind = 'grant' for update", [grantId]))[0];
    if (!g) throw new MoneyError("grant_not_found", 404);
    if ((await tx.query("select 1 from payment_ledger where grant_id = $1 and kind = 'refund'", [grantId])).length) throw new MoneyError("already_refunded", 409);
    if ((await tx.query("select 1 from payment_ledger where grant_id = $1 and kind = 'revoke'", [grantId])).length) throw new MoneyError("already_revoked", 409);
    await withdrawGrant(tx, g, "revoked");
    const row = (await tx.query<{ id: string; seq: string }>(
      `insert into payment_ledger (kind, user_id, account_email, product, effective_plan, method, amount_paise, note, admin_email, grant_id, before_state, after_state)
       values ('revoke', $1, $2, $3, $4, $5, 0, $6, $7, $8, '{}'::jsonb, '{"access":"ended"}'::jsonb) returning id, seq::text as seq`,
      [g.user_id, g.account_email, g.product, g.effective_plan, g.method, o.reason.slice(0, 300), o.adminEmail, grantId]))[0];
    return { ledgerId: row.id, receiptNumber: Number(row.seq) };
  });
}

/**
 * Refund: full amount, only within 7 days of the grant, only if no AI credits have been used, and only to the
 * same UPI ID or account (the admin confirms that in the form). Writes a refund row and revokes at the same time.
 */
export async function refundGrant(db: Db, grantId: string, o: { adminEmail: string; reference: string; note: string; now?: Date }) {
  const now = o.now ?? new Date();
  const refNorm = normaliseReference(o.reference);
  return db.transaction(async (tx) => {
    const g = (await tx.query<LedgerGrant>("select * from payment_ledger where id = $1 and kind = 'grant' for update", [grantId]))[0];
    if (!g) throw new MoneyError("grant_not_found", 404);
    if (g.method === "free") throw new MoneyError("free_is_not_refundable", 409);
    if (g.amount_paise <= 0) throw new MoneyError("nothing_to_refund", 409);
    const refErr = checkReference(g.method as Method, refNorm);
    if (refErr || refNorm === "") throw new MoneyError(refErr ?? "refund_reference_required", 400);
    if ((await tx.query("select 1 from payment_ledger where grant_id = $1 and kind = 'refund'", [grantId])).length) throw new MoneyError("already_refunded", 409);
    if (now.getTime() - new Date(g.created_at).getTime() > REFUND_WINDOW_DAYS * 86_400_000) throw new MoneyError("refund_window_closed", 409);
    // Credits used can only be checked while the account exists. After deletion the grant has no user, so refuse.
    if (!g.user_id) throw new MoneyError("refund_account_deleted", 409);
    const used = (await tx.query<{ n: string }>("select coalesce(sum(used), 0)::text as n from credit_grants where user_id = $1", [g.user_id]))[0];
    if (Number(used?.n ?? 0) > 0) throw new MoneyError("credits_used", 409);
    const refundBy = addWorkingDays(now, 7);
    let row: { id: string; seq: string };
    try {
      row = (await tx.query<{ id: string; seq: string }>(
        `insert into payment_ledger (kind, user_id, account_email, product, effective_plan, method, amount_paise, reference, reference_norm, note, admin_email, grant_id, before_state, after_state)
         values ('refund', $1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, '{}'::jsonb, $11::jsonb) returning id, seq::text as seq`,
        [g.user_id, g.account_email, g.product, g.effective_plan, g.method, g.amount_paise, refNorm,
          (o.note || "Refund to the same UPI ID or account").slice(0, 300), o.adminEmail, grantId,
          JSON.stringify({ refundDueBy: refundBy.toISOString(), grantedOn: new Date(g.created_at).toISOString() })]))[0];
    } catch (e) {
      // A reference already used by another payment: a clean 409, not an opaque 500.
      if (isUnique(e)) throw new MoneyError("duplicate_reference", 409);
      throw e;
    }
    await withdrawGrant(tx, g, "refund");
    return { ledgerId: row.id, receiptNumber: Number(row.seq), refundDueBy: refundBy.toISOString() };
  });
}

/** Account deletion: ledger rows stay (8-year books rule) but lose the person's user id and email. */
export async function anonymiseLedger(db: Db, userId: string) {
  await db.transaction(async (tx) => {
    await tx.query("select set_config('gmd.anonymise', 'on', true)");
    await tx.query("update payment_ledger set user_id = null, account_email = null where user_id = $1", [userId]);
  });
}

/** Order code and WhatsApp message. The server stores the order, so the admin can match it without retyping the email. */
export async function createOrder(db: Db, userId: string, product: Product, waNumber: string, upiId: string) {
  const amount = PRICE_PAISE[product];
  if (product === "pack") {
    // Same rule as grantAccess: a pack needs an active Basic or Plus plan.
    const live = await db.query(`select 1 from subscriptions where user_id = $1 and ${LIVE_SQL} limit 1`, [userId]);
    if (!live.length) throw new MoneyError("pack_needs_plan", 409);
  }
  let code = "";
  for (let i = 0; i < 5; i++) {
    code = newOrderCode();
    try {
      await db.query("insert into pay_orders (code, user_id, product, amount_paise) values ($1, $2, $3, $4)", [code, userId, product, amount]);
      break;
    } catch (e) {
      if (!isUnique(e) || i === 4) throw e;
    }
  }
  const name = PRODUCT_NAME[product];
  // Only the order code goes in the link: no email or other personal data in a URL. The admin finds the account by code.
  const message = `Hi, I want to pay for ${name}: ${priceText(amount)}. Order code: ${code}`;
  return {
    code,
    product,
    productName: name,
    amountPaise: amount,
    priceText: priceText(amount),
    whatsappUrl: `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`,
    upiId,
    upiNote: code,
    refundText: REFUND_POLICY,
    afterPayment: "Access is switched on by hand after the founder sees the payment in his bank or UPI app. Send the UPI reference you paid with (or the bank reference) if asked. Nothing is pre-ticked; you are not charged again automatically.",
  };
}

export type ReceiptView = {
  receiptNumber: number; issuedAt: string; issuedAtIst: string; accountEmail: string | null; item: string; amount: string;
  amountPaise: number; method: string; reference: string | null; paidTo: string; seller: Config["business"];
  refundPolicy: string; refunded: boolean; refundedOn: string | null; plan: string | null; periodEnd: string | null; title: string;
};

const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
export const formatIst = (d: Date) => `${IST.format(d)} IST`;

/** Receipt page data for one grant. Not a tax invoice: no GSTIN, because the business is not GST registered. */
export async function receiptFor(db: Db, cfg: Config, ledgerId: string, userId: string | null): Promise<ReceiptView | null> {
  const g = (await db.query<LedgerGrant & { seq: string; reference: string | null; period_end: Date | null }>(
    `select id, kind, user_id, account_email, product, effective_plan, method, amount_paise, reference, created_at, period_end,
       seq::text as seq from payment_ledger where id = $1 and kind = 'grant' ${userId ? "and user_id = $2" : ""}`, userId ? [ledgerId, userId] : [ledgerId]))[0];
  if (!g) return null;
  const refund = (await db.query<{ created_at: Date }>("select created_at from payment_ledger where grant_id = $1 and kind = 'refund'", [ledgerId]))[0];
  const product = (g.product ?? "basic") as Product | "licence";
  const isPack = product === "pack";
  const paid = g.method !== "free" && g.amount_paise > 0;
  const item = isPack ? CREDIT_PACK.name : product === "licence" ? `Coupon, free (${g.effective_plan ?? "plus"})` : PRODUCT_NAME[product as Product] ?? "Get Me Deployed";
  return {
    title: "Receipt",
    receiptNumber: Number(g.seq),
    issuedAt: new Date(g.created_at).toISOString(),
    issuedAtIst: formatIst(new Date(g.created_at)),
    accountEmail: g.account_email,
    item,
    amount: paid ? priceText(g.amount_paise) : "Rs 0 (free)",
    amountPaise: g.amount_paise,
    method: g.method === "upi" ? "UPI" : g.method === "bank" ? "Bank transfer" : "Free (no payment)",
    reference: g.reference,
    paidTo: cfg.payeeName || "(seller name not set)",
    seller: cfg.business,
    refundPolicy: REFUND_POLICY,
    refunded: !!refund,
    refundedOn: refund ? formatIst(new Date(refund.created_at)) : null,
    plan: g.effective_plan,
    periodEnd: g.period_end ? new Date(g.period_end).toISOString() : null,
  };
}

export const istDay = (d: Date) => localDay(d, "Asia/Kolkata");
