import type { Express, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { LIVE_SQL } from "../billing.js";
import { balance } from "../credits.js";
import { isPlanId } from "../plans.js";
import { BROWSER_EVENTS, cleanProps, isRouteName, optedOutByBrowser, recordEvent, recordOnce, recordRouteView } from "./analytics.js";
import { couponBatchInput, createBatch, disableCode, listLicences, redeemCode } from "./licences.js";
import { toCsv } from "./csv.js";
import { health, recordBrowserError } from "./observe.js";
import { createOrder, grantAccess, MoneyError, receiptFor, refundGrant, revokeGrant, type Method, type Product } from "./money.js";

/**
 * Launch endpoints. Admin rights come only from ADMIN_EMAILS (checked on every admin call through the same
 * isAdmin flag the rest of the API uses). Every admin write needs the same-origin guard, a confirm flag and the
 * target's email typed again (confirmEmail), so a mis-click cannot move money or access.
 */

export type LaunchDeps = {
  cfg: Config;
  db: Db;
  requireUser: RequestHandler;
  originGuard: RequestHandler;
  /** The signed-in person, or undefined. Used by public endpoints that behave differently when signed in. */
  currentUser: (req: Request) => Promise<{ id: string; email: string; isAdmin: boolean } | undefined>;
};

type Authed = Request & { user: { id: string; email: string; name: string; isAdmin: boolean } };
const U = (req: Request) => (req as Authed).user;
const normEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const METHODS: Method[] = ["upi", "bank", "free"];
const PRODUCTS: Product[] = ["basic", "plus", "pack"];
const FEEDBACK_CATEGORIES = ["confusing", "broken", "slow", "idea", "other"] as const;

/** Ids in URLs are checked before they reach the database, so a malformed id is a 404, not a server error. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

const limit = (windowMs: number, n: number) => rateLimit({ windowMs, limit: n, standardHeaders: true, legacyHeaders: false });

function sendErr(res: Response, e: unknown) {
  if (e instanceof MoneyError) { res.status(e.status).json({ error: e.code }); return; }
  throw e;
}

export function mountLaunch(app: Express, deps: LaunchDeps, g: { requireUser: RequestHandler; originGuard: RequestHandler }) {
  const { cfg, db } = deps;
  const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p))[0];
  const requireAdmin: RequestHandler = (req, res, next) => { if (U(req)?.isAdmin) next(); else res.status(403).json({ error: "forbidden" }); };
  const adminWrite = [g.requireUser, requireAdmin, g.originGuard];
  const admin = [g.requireUser, requireAdmin];
  const redeemLimiter = limit(3_600_000, 20);
  const orderLimiter = limit(3_600_000, 20);
  const feedbackLimiter = limit(3_600_000, 30); // per IP; the per-account limit (5 an hour) is checked in the route
  const eventLimiter = limit(60_000, 120);
  const clientErrorLimiter = limit(3_600_000, 20);
  const homeIsIndia = async (userId: string) => (await one<{ home_country: string | null }>("select home_country from profiles where user_id = $1", [userId]))?.home_country === "IN";

  // ---------- Health (cheap, no user data, no internal detail) ----------
  app.get("/api/health", async (_req, res) => {
    const h = await health(db);
    res.status(h.status).json(h.body);
  });

  // ---------- Browser errors: 4 KB body cap is applied in app.ts, message scrubbed and cut to 500 characters ----------
  app.post("/api/client-errors", clientErrorLimiter, async (req, res) => {
    const b = (req.body ?? {}) as { message?: unknown; source?: unknown; route?: unknown };
    if (typeof b.message !== "string" || b.message.length === 0) { res.status(400).json({ error: "bad_request" }); return; }
    await recordBrowserError(db, { message: b.message, source: String(b.source ?? "window"), route: String(b.route ?? "other") });
    res.status(204).end();
  });

  // ---------- Analytics: signed-in events and signed-out page counts ----------
  app.get("/api/analytics/settings", g.requireUser, async (req, res) => {
    const r = await one<{ analytics_off: boolean }>("select analytics_off from users where id = $1", [U(req).id]);
    res.json({ enabled: !r?.analytics_off, respectsDoNotTrack: true, respectsGpc: true });
  });

  app.patch("/api/analytics/settings", g.originGuard, g.requireUser, async (req, res) => {
    const enabled = (req.body as { enabled?: unknown })?.enabled;
    if (typeof enabled !== "boolean") { res.status(400).json({ error: "bad_request" }); return; }
    await db.query("update users set analytics_off = $2 where id = $1", [U(req).id, !enabled]);
    res.json({ enabled });
  });

  app.post("/api/analytics/event", eventLimiter, g.originGuard, async (req, res) => {
    // Do Not Track / Sec-GPC: nothing from the browser is recorded at all.
    if (optedOutByBrowser({ dnt: req.get("dnt"), gpc: req.get("sec-gpc") })) { res.status(204).end(); return; }
    const b = (req.body ?? {}) as { name?: unknown; props?: unknown };
    const name = typeof b.name === "string" ? b.name : "";
    if (!(BROWSER_EVENTS as readonly string[]).includes(name)) { res.status(204).end(); return; }
    const props = cleanProps(b.props);
    // Signed-out browser page views are not recorded (cut). Signed-out counts come from the server, see publicPageCounter.
    const u = await deps.currentUser(req);
    if (u) await recordEvent(db, u.id, name, props);
    res.status(204).end();
  });

  // ---------- Feedback (reviews). Never published automatically. Consent to quote is off by default. ----------
  // "Tell us what was hard": a category, an optional rating, a comment, and the page the person was on (sent by the app).
  app.post("/api/feedback", feedbackLimiter, g.originGuard, g.requireUser, async (req, res) => {
    const b = (req.body ?? {}) as { rating?: unknown; comment?: unknown; page?: unknown; consentQuote?: unknown; category?: unknown };
    const hasRating = b.rating !== undefined && b.rating !== null && b.rating !== "";
    const rating = hasRating ? (typeof b.rating === "number" ? b.rating : Number(b.rating)) : null;
    if (hasRating && (!Number.isInteger(rating) || rating! < 1 || rating! > 5)) { res.status(400).json({ error: "rating_1_to_5" }); return; }
    const comment = typeof b.comment === "string" ? b.comment.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 1000) : "";
    if (rating === null && !comment) { res.status(400).json({ error: "rating_or_comment" }); return; }
    const category = typeof b.category === "string" && (FEEDBACK_CATEGORIES as readonly string[]).includes(b.category) ? b.category : "other";
    const page = isRouteName(b.page) ? b.page : "other";
    const recent = await one<{ n: string }>("select count(*)::text as n from feedback where user_id = $1 and created_at > now() - interval '1 hour'", [U(req).id]);
    if (Number(recent?.n ?? 0) >= 5) { res.status(429).json({ error: "too_many_feedback" }); return; }
    await db.query("insert into feedback (user_id, rating, comment, page, consent_quote, category) values ($1, $2, $3, $4, $5, $6)",
      [U(req).id, rating, comment, page, b.consentQuote === true, category]);
    res.status(201).json({ ok: true });
  });

  // ---------- Manual pay (WhatsApp + UPI) while Razorpay is not live. India only. ----------
  app.get("/api/manual-pay/status", g.requireUser, async (req, res) => {
    const enabled = cfg.manualPay.enabled;
    const india = enabled ? await homeIsIndia(U(req).id) : false;
    res.json({ enabled, eligible: enabled && india, reason: !enabled ? "not_available" : india ? null : "india_only" });
  });

  app.post("/api/manual-pay/orders", orderLimiter, g.originGuard, g.requireUser, async (req, res) => {
    if (!cfg.manualPay.enabled) { res.status(404).json({ error: "not_available" }); return; }
    if (!(await homeIsIndia(U(req).id))) { res.status(403).json({ error: "india_only" }); return; }
    const product = (req.body as { product?: unknown })?.product;
    if (typeof product !== "string" || !(PRODUCTS as string[]).includes(product)) { res.status(400).json({ error: "invalid_product" }); return; }
    try {
      const order = await createOrder(db, U(req).id, product as Product, cfg.manualPay.whatsappNumber, cfg.manualPay.upiId);
      await recordEvent(db, U(req).id, "whatsapp_pay_click", { plan: product }).catch(() => {});
      res.status(201).json({ ...order, seller: cfg.business, paidTo: cfg.payeeName });
    } catch (e) { sendErr(res, e); }
  });

  // ---------- Receipts ----------
  app.get("/api/receipts", g.requireUser, async (req, res) => {
    const rows = await db.query(`select id, seq::text as seq, product, method, amount_paise as "amountPaise", created_at as "createdAt"
      from payment_ledger where user_id = $1 and kind = 'grant' order by created_at desc limit 100`, [U(req).id]);
    res.json({ receipts: rows.map((r) => ({ ...(r as object), receiptNumber: Number((r as { seq: string }).seq) })) });
  });

  app.get("/api/receipts/:id", g.requireUser, async (req, res) => {
    const r = isUuid(req.params.id) ? await receiptFor(db, cfg, req.params.id, U(req).id) : null;
    if (!r) { res.status(404).json({ error: "not_found" }); return; }
    res.json({ receipt: r });
  });

  // ---------- Free launch licences ----------
  app.post("/api/licences/redeem", redeemLimiter, g.originGuard, g.requireUser, async (req, res) => {
    const code = (req.body as { code?: unknown })?.code;
    if (typeof code !== "string" || code.length > 64) { res.status(400).json({ error: "code_not_valid" }); return; }
    try {
      const r = await redeemCode(db, U(req).id, code);
      res.json({ ok: true, ...r });
    } catch (e) { sendErr(res, e); }
  });

  // ---------- Admin: find, grant, revoke, refund ----------
  app.get("/api/admin/payments/lookup", ...admin, async (req, res) => {
    const email = normEmail(req.query.email);
    const u = await one<{ id: string; email: string; name: string; createdAt: Date; homeCountry: string | null; analyticsOff: boolean }>(
      `select u.id, u.email, u.name, u.created_at as "createdAt", p.home_country as "homeCountry", u.analytics_off as "analyticsOff"
       from users u left join profiles p on p.user_id = u.id where u.email = $1`, [email]);
    if (!u) { res.status(404).json({ error: "user_not_found" }); return; }
    const sub = await one(`select plan, provider, status, current_period_end as "periodEnd", cancel_at_period_end as "cancelAtPeriodEnd"
      from subscriptions where user_id = $1 and ${LIVE_SQL} order by current_period_end desc limit 1`, [u.id]);
    const ledger = await db.query(`select id, seq::text as seq, kind, product, method, amount_paise as "amountPaise", reference, effective_plan as "effectivePlan",
        period_end as "periodEnd", created_at as "createdAt" from payment_ledger where user_id = $1 order by created_at desc limit 30`, [u.id]);
    res.json({
      user: u, liveSubscription: sub ?? null, aiCreditsLeft: await balance(db, u.id),
      ledger: ledger.map((r) => ({ ...(r as object), receiptNumber: Number((r as { seq: string }).seq) })),
    });
  });

  // An empty email (an anonymised account) can never be confirmed: the admin must type a real one.
  const confirmed = (b: Record<string, unknown>, email: string) => b.confirmed === true && email !== "" && normEmail(b.confirmEmail) === email;

  app.post("/api/admin/payments/grant", ...adminWrite, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const email = normEmail(b.email);
    if (!EMAIL_RE.test(email)) { res.status(400).json({ error: "invalid_email" }); return; }
    if (!confirmed(b, email)) { res.status(400).json({ error: "confirmation_required" }); return; }
    const target = await one<{ id: string }>("select id from users where email = $1", [email]);
    if (!target) { res.status(404).json({ error: "user_not_found" }); return; }
    if (b.pack === true && b.plan) { res.status(400).json({ error: "one_product_only" }); return; }
    const product = (b.pack === true ? "pack" : b.plan) as Product | undefined;
    if (!product || !(PRODUCTS as string[]).includes(product)) { res.status(400).json({ error: "product_required" }); return; }
    if (product !== "pack" && !isPlanId(product)) { res.status(400).json({ error: "invalid_plan" }); return; }
    if (!METHODS.includes(b.method as Method)) { res.status(400).json({ error: "invalid_method" }); return; } // cash is not a method
    const amount = typeof b.amountPaise === "number" ? b.amountPaise : Number(b.amountPaise);
    if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) { res.status(400).json({ error: "invalid_amount" }); return; }
    const days = b.days === undefined || b.days === "" ? 30 : Number(b.days);
    const note = typeof b.note === "string" ? b.note.slice(0, 300) : "";
    const orderCode = typeof b.orderCode === "string" && b.orderCode.trim() ? b.orderCode : null;
    const before = await one(`select plan, provider, current_period_end as "periodEnd" from subscriptions where user_id = $1 and ${LIVE_SQL} order by current_period_end desc limit 1`, [target.id]);
    try {
      // The money change and its audit row commit together, or neither does.
      const r = await db.transaction(async (tx) => {
        const granted = await grantAccess(tx, {
          userId: target.id, product, method: b.method as Method, amountPaise: amount,
          reference: typeof b.reference === "string" ? b.reference : null, orderCode, note,
          days: Number.isFinite(days) ? days : 30, credits: null, source: orderCode ? "order" : "admin", adminEmail: U(req).email,
        });
        await tx.query("insert into admin_audit (admin_email, action, target, before_state, after_state) values ($1, 'grant', $2, $3::jsonb, $4::jsonb)",
          [U(req).email, email, JSON.stringify(before ?? {}), JSON.stringify({ ledgerId: granted.ledgerId, receiptNumber: granted.receiptNumber, product, method: b.method, amountPaise: amount, plan: granted.plan, periodEnd: granted.periodEnd, pack: granted.pack })]);
        return granted;
      });
      res.status(201).json({ ok: true, ...r });
    } catch (e) { sendErr(res, e); }
  });

  app.post("/api/admin/payments/revoke", ...adminWrite, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const grant = isUuid(b.grantId) ? await one<{ account_email: string | null }>("select account_email from payment_ledger where id = $1 and kind = 'grant'", [b.grantId]) : undefined;
    if (!grant) { res.status(404).json({ error: "grant_not_found" }); return; }
    const email = normEmail(grant.account_email);
    if (!confirmed(b, email)) { res.status(400).json({ error: "confirmation_required" }); return; }
    const reason = typeof b.reason === "string" ? b.reason.trim() : "";
    if (!reason) { res.status(400).json({ error: "reason_required" }); return; }
    try {
      const r = await db.transaction(async (tx) => {
        const revoked = await revokeGrant(tx, b.grantId as string, { adminEmail: U(req).email, reason });
        await tx.query("insert into admin_audit (admin_email, action, target, after_state) values ($1, 'revoke', $2, $3::jsonb)", [U(req).email, email, JSON.stringify({ grantId: b.grantId, ledgerId: revoked.ledgerId, reason })]);
        return revoked;
      });
      res.json({ ok: true, ...r });
    } catch (e) { sendErr(res, e); }
  });

  app.post("/api/admin/payments/refund", ...adminWrite, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const grant = isUuid(b.grantId) ? await one<{ account_email: string | null }>("select account_email from payment_ledger where id = $1 and kind = 'grant'", [b.grantId]) : undefined;
    if (!grant) { res.status(404).json({ error: "grant_not_found" }); return; }
    const email = normEmail(grant.account_email);
    if (!confirmed(b, email)) { res.status(400).json({ error: "confirmation_required" }); return; }
    // The refund goes back only to the same UPI ID or account. The admin confirms that in the form.
    if (b.sameAccount !== true) { res.status(400).json({ error: "same_account_confirmation_required" }); return; }
    if (typeof b.reference !== "string" || !b.reference.trim()) { res.status(400).json({ error: "refund_reference_required" }); return; }
    try {
      const r = await db.transaction(async (tx) => {
        const refunded = await refundGrant(tx, b.grantId as string, { adminEmail: U(req).email, reference: b.reference as string, note: typeof b.note === "string" ? b.note.slice(0, 300) : "" });
        await tx.query("insert into admin_audit (admin_email, action, target, after_state) values ($1, 'refund', $2, $3::jsonb)", [U(req).email, email, JSON.stringify({ grantId: b.grantId, ledgerId: refunded.ledgerId, refundDueBy: refunded.refundDueBy })]);
        return refunded;
      });
      res.json({ ok: true, ...r });
    } catch (e) { sendErr(res, e); }
  });

  app.get("/api/admin/payments/ledger", ...admin, async (req, res) => {
    const n = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const rows = await db.query(`select id, seq::text as seq, kind, account_email as "accountEmail", product, effective_plan as "effectivePlan", method,
      amount_paise as "amountPaise", reference, order_code as "orderCode", note, admin_email as "adminEmail", grant_id as "grantId", created_at as "createdAt"
      from payment_ledger order by seq desc limit ${n}`);
    res.json({ rows: rows.map((r) => ({ ...(r as object), receiptNumber: Number((r as { seq: string }).seq) })) });
  });

  /** Month totals for reconciling against the bank statement (IST months). */
  app.get("/api/admin/payments/summary", ...admin, async (_req, res) => {
    const months = await db.query(`select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM') as month,
        count(*) filter (where kind = 'grant' and method in ('upi', 'bank'))::int as payments,
        coalesce(sum(case when kind = 'grant' and method in ('upi', 'bank') then amount_paise when kind = 'refund' then -amount_paise else 0 end), 0)::bigint::text as "netPaise",
        count(*) filter (where kind = 'refund')::int as refunds
      from payment_ledger group by 1 order by 1 desc limit 24`);
    res.json({ months, note: "Net = payments by UPI or bank minus refunds. Reconcile this monthly against the bank statement. Not a tax invoice; ask a CA about your filing." });
  });

  app.get("/api/admin/payments/ledger.csv", ...admin, async (_req, res) => {
    const rows = await db.query(`select seq::text as seq, created_at, kind, account_email, product, effective_plan, method, amount_paise, reference, order_code, note, admin_email, grant_id
      from payment_ledger order by seq`);
    const csv = toCsv(["receipt_no", "created_at_utc", "kind", "account_email", "product", "plan", "method", "amount_rs", "reference", "order_code", "note", "admin_email", "grant_id"],
      rows.map((r) => { const x = r as Record<string, unknown>; return [x.seq, x.created_at, x.kind, x.account_email, x.product, x.effective_plan, x.method, (Number(x.amount_paise) / 100).toFixed(2), x.reference, x.order_code, x.note, x.admin_email, x.grant_id]; }));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=\"payments-ledger.csv\"");
    res.send(csv);
  });

  // ---------- Admin: licences ----------
  // Coupons: the server fills in the defaults (Plus, 30 days, no AI credits, redeem for 14 days) when a field is left out.
  app.post("/api/admin/licences", ...adminWrite, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    try {
      const r = await createBatch(db, couponBatchInput(b, U(req).email));
      res.status(201).json(r);
    } catch (e) {
      if (e instanceof MoneyError) { res.status(e.status).json({ error: e.code }); return; }
      throw e;
    }
  });

  app.get("/api/admin/licences", ...admin, async (_req, res) => { res.json(await listLicences(db)); });

  app.post("/api/admin/licences/:id/disable", ...adminWrite, async (req, res) => {
    if (!isUuid(req.params.id)) { res.status(404).json({ error: "code_not_found" }); return; }
    try { await disableCode(db, req.params.id, U(req).email); res.json({ ok: true }); } catch (e) { sendErr(res, e); }
  });

  // ---------- Admin: feedback, audit, errors, analytics ----------
  app.get("/api/admin/feedback", ...admin, async (req, res) => {
    const n = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    // freeAccess: the writer had a free launch licence. A public quote from them must say "received free access".
    const rows = await db.query(`select f.id, f.rating, f.category, f.comment, f.page, f.consent_quote as "consentQuote", f.created_at as "createdAt", u.email,
      exists (select 1 from payment_ledger l where l.user_id = f.user_id and l.method = 'free') as "freeAccess"
      from feedback f left join users u on u.id = f.user_id order by f.created_at desc limit ${n}`);
    res.json({ rows });
  });

  app.get("/api/admin/feedback.csv", ...admin, async (_req, res) => {
    const rows = await db.query(`select f.created_at, f.rating, f.category, f.page, f.consent_quote, f.comment, u.email,
      exists (select 1 from payment_ledger l where l.user_id = f.user_id and l.method = 'free') as free_access
      from feedback f left join users u on u.id = f.user_id order by f.created_at desc`);
    const csv = toCsv(["created_at_utc", "rating", "category", "page", "consent_to_quote", "comment", "email", "free_access"],
      rows.map((r) => { const x = r as Record<string, unknown>; return [x.created_at, x.rating, x.category, x.page, x.consent_quote, x.comment, x.email, x.free_access]; }));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=\"feedback.csv\"");
    res.send(csv);
  });

  app.get("/api/admin/audit", ...admin, async (req, res) => {
    const n = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    res.json({ rows: await db.query(`select id, admin_email as "adminEmail", action, target, before_state as "before", after_state as "after", created_at as "createdAt"
      from admin_audit order by created_at desc limit ${n}`) });
  });

  app.get("/api/admin/errors", ...admin, async (_req, res) => {
    res.json({ rows: await db.query(`select id, source, request_id as "requestId", route, status, message, created_at as "createdAt" from error_events order by created_at desc limit 100`) });
  });

  /** Admin analytics: numbers and tables only. No chart library. Active users count only people who have analytics on. */
  app.get("/api/admin/analytics", ...admin, async (_req, res) => {
    const totals = await one(`select (select count(*) from users)::int as users,
        (select count(*) from subscriptions where ${LIVE_SQL})::int as "liveSubscriptions",
        (select count(*) from matches)::int as matches,
        (select count(*) from feedback)::int as feedback,
        (select round(avg(rating), 2)::float8 from feedback) as "avgRating"`);
    // Only people with usage analytics on count, and only the last 30 days are scanned.
    const active = await one(`select count(distinct e.user_id) filter (where e.created_at > now() - interval '1 day')::int as dau,
        count(distinct e.user_id) filter (where e.created_at > now() - interval '7 days')::int as wau,
        count(distinct e.user_id) filter (where e.created_at > now() - interval '30 days')::int as mau
      from analytics_events e join users u on u.id = e.user_id
      where e.user_id is not null and not u.analytics_off and e.created_at > now() - interval '30 days'`);
    const signupsPerDay = await db.query(`select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, count(*)::int as signups
      from users where created_at > now() - interval '30 days' group by 1 order by 1`);
    const funnel = await one(`select (select count(*) from users)::int as "signedUp",
        (select count(*) from profiles where onboarded_at is not null)::int as onboarded,
        (select count(distinct user_id) from subscriptions where ${LIVE_SQL})::int as "hasPlan",
        (select count(distinct user_id) from analytics_events where name = 'apply_link_click')::int as "clickedApply"`);
    const features = await db.query(`select name, count(*)::int as events from analytics_events where created_at > now() - interval '30 days' group by name order by events desc`);
    const planMix = await db.query(`select plan, provider, count(*)::int as subscriptions from subscriptions where ${LIVE_SQL} group by 1, 2 order by 1, 2`);
    const revenue = await db.query(`select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM') as month,
        coalesce(sum(case when kind = 'grant' and method in ('upi', 'bank') then amount_paise when kind = 'refund' then -amount_paise else 0 end), 0)::bigint::text as "netPaise"
      from payment_ledger group by 1 order by 1 desc limit 12`);
    const aiMonth = await one<{ spent: number }>("select coalesce((select spent_paise from ai_budget where month = to_char(now() at time zone 'UTC', 'YYYY-MM')), 0)::int as spent");
    const ai24 = await one<{ calls: number; paise: number }>(`select count(*)::int as calls,
        coalesce(sum(case when status = 'committed' then est_cost_paise else reserved_cost_paise end), 0)::int as "paise"
      from ai_ledger where status in ('reserved', 'committed') and created_at > now() - interval '24 hours'`);
    const sources = await db.query(`select kind, company, enabled, last_ok_at as "lastOkAt", fail_count as "failCount", left(coalesce(last_error, ''), 200) as "lastError", last_count as "lastCount"
      from sources order by last_ok_at desc nulls last limit 200`);
    const errors = await db.query(`select source, route, status, message, created_at as "createdAt" from error_events order by created_at desc limit 100`);
    res.json({
      totals, active, signupsPerDay, funnel, features, planMix, revenue,
      ai: { monthSpentPaise: aiMonth?.spent ?? 0, last24hCalls: ai24?.calls ?? 0, last24hPaise: ai24?.paise ?? 0, dailyCapRs: cfg.aiDailyCapRs },
      sources, errors,
      notes: ["Active users count only people who have usage analytics on.", "Retention: 180 days for events, 30 days for errors."],
    });
  });

}

/**
 * Signed-out counts, server-side only: one count per day for each visit to the public config (the first call a
 * browser makes when the site loads). Counted by route name, with no identifier. Respects DNT and Sec-GPC.
 * Mounted before the public config route so it sees the response.
 */
export function publicPageCounter(db: Db): RequestHandler {
  return (req, res, next) => {
    res.on("finish", () => {
      if (res.statusCode !== 200 || req.method !== "GET") return;
      if (optedOutByBrowser({ dnt: req.get("dnt"), gpc: req.get("sec-gpc") })) return;
      void recordRouteView(db, "home").catch(() => {});
    });
    next();
  };
}

/** Records "signup" once per account (called from the sign-in handlers). Never throws: analytics must not block sign-in. */
export async function recordSignup(db: Db, userId: string): Promise<void> {
  await recordOnce(db, userId, "signup").catch((e) => console.error("analytics write failed:", (e as Error).message));
}
