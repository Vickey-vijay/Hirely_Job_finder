import type { Express, Request, RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { MAX_EVENTS_PER_CALL, optedOut, recordTelemetry, sanitiseEvents } from "./telemetry.js";
import { toCsv } from "./launch/csv.js";

/**
 * Telemetry endpoints.
 *   POST /api/t                       browser batch (works signed in or out; 204; no body in the reply)
 *   GET  /api/admin/telemetry/...     admin only (ADMIN_EMAILS). Numbers and tables; CSV export.
 * Every admin query reads raw rows (last 90 days) and the rolled totals (older) together, so the numbers do not
 * change when the nightly rollup runs. Rolled rows never hold user ids.
 */

export type TelemetryDeps = {
  cfg: Config;
  db: Db;
  requireUser: RequestHandler;
  originGuard: RequestHandler;
  currentUser: (req: Request) => Promise<{ id: string; email: string; isAdmin: boolean } | undefined>;
};

type Authed = Request & { user: { id: string; email: string; name: string; isAdmin: boolean } };
const U = (req: Request) => (req as Authed).user;

/** Today in IST, as SQL. Used in every window so the admin day boundaries match the rest of the app. */
const TODAY = "(now() at time zone 'Asia/Kolkata')::date";

/** Raw events (last `$1` days) and rolled totals, as one set. Rows are disjoint, so sums are exact. */
export const TEL_ALL = `(
  select (created_at at time zone 'Asia/Kolkata')::date as day, name, coalesce(el, '') as el, route, (user_id is not null) as signed_in, count(*)::bigint as events
  from telemetry_events where created_at > now() - make_interval(days => $1::int) group by 1, 2, 3, 4, 5
  union all
  select day, name, el, route, signed_in, events from telemetry_daily where day > ${TODAY} - $1::int
)`;

/** AI calls (committed) and rolled AI totals, one row per day, person and feature. */
export const AI_ALL = `(
  select (created_at at time zone 'Asia/Kolkata')::date as day, user_id, feature, count(*)::bigint as calls,
         sum(tokens_in)::bigint as tokens_in, sum(tokens_out)::bigint as tokens_out, sum(est_cost_paise)::bigint as cost_paise
  from ai_ledger where status = 'committed' and created_at > now() - make_interval(days => $1::int) group by 1, 2, 3
  union all
  select day, user_id, feature, calls::bigint, tokens_in, tokens_out, cost_paise from telemetry_ai_daily where day > ${TODAY} - $1::int
)`;

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function mountTelemetry(app: Express, deps: TelemetryDeps) {
  const { db } = deps;
  const requireAdmin: RequestHandler = (req, res, next) => { if (U(req)?.isAdmin) next(); else res.status(403).json({ error: "forbidden" }); };
  const admin = [deps.requireUser, requireAdmin];
  const batchLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });

  // ---------- Browser batch ----------
  app.post("/api/t", batchLimiter, deps.originGuard, async (req, res) => {
    // Do Not Track and Sec-GPC: nothing is recorded, and the reply is the same 204.
    if (optedOut({ dnt: req.get("dnt"), gpc: req.get("sec-gpc") })) { res.status(204).end(); return; }
    const raw = (req.body as { events?: unknown } | undefined)?.events;
    if (!Array.isArray(raw) || raw.length > MAX_EVENTS_PER_CALL) { res.status(400).json({ error: "bad_request", max: MAX_EVENTS_PER_CALL }); return; }
    const events = sanitiseEvents(raw);
    const u = await deps.currentUser(req);
    await recordTelemetry(db, { userId: u?.id ?? null, events });
    res.status(204).end();
  });

  // ---------- Actives, new vs returning, retention ----------
  app.get("/api/admin/telemetry/actives", ...admin, async (_req, res) => {
    const today = await db.query<{ day: string }>(`select to_char(${TODAY}, 'YYYY-MM-DD') as day`);
    const counts = await db.query(`select (select count(distinct user_id) from user_activity_days where day = ${TODAY})::int as dau,
        (select count(distinct user_id) from user_activity_days where day > ${TODAY} - 7)::int as wau,
        (select count(distinct user_id) from user_activity_days where day > ${TODAY} - 30)::int as mau`);
    const daily = await db.query(`select to_char(a.day, 'YYYY-MM-DD') as day, count(*)::int as active,
        count(*) filter (where (u.created_at at time zone 'Asia/Kolkata')::date = a.day)::int as "new",
        count(*) filter (where (u.created_at at time zone 'Asia/Kolkata')::date < a.day)::int as "returning"
      from user_activity_days a join users u on u.id = a.user_id
      where a.day > ${TODAY} - 30 group by a.day order by a.day`);
    res.json({ today: today[0]?.day, ...counts[0], daily, notes: ["Active = signed in and opened the app that day (IST). People with analytics off are not counted.", "Returning = active on a day after their sign-up day."] });
  });

  /** Retention by sign-up week (last 12 weeks): share of each week's sign-ups that were active later. */
  app.get("/api/admin/telemetry/retention", ...admin, async (_req, res) => {
    const rows = await db.query(`with cohort as (
        select u.id, (u.created_at at time zone 'Asia/Kolkata')::date as signup_day,
               date_trunc('week', u.created_at at time zone 'Asia/Kolkata')::date as week
        from users u where u.created_at > now() - interval '84 days')
      select to_char(c.week, 'YYYY-MM-DD') as "weekStart", count(*)::int as signups,
        count(*) filter (where exists (select 1 from user_activity_days a where a.user_id = c.id and a.day > c.signup_day and a.day <= c.signup_day + 7))::int as "activeDays1to7",
        count(*) filter (where exists (select 1 from user_activity_days a where a.user_id = c.id and a.day > c.signup_day + 7 and a.day <= c.signup_day + 30))::int as "activeDays8to30"
      from cohort c group by c.week order by c.week`);
    res.json({ rows, notes: ["A week's retention is complete only 30 days after it ends; the latest weeks are still filling in."] });
  });

  // ---------- Funnel, page views, buttons ----------
  app.get("/api/admin/telemetry/funnel", ...admin, async (req, res) => {
    const days = clampInt(req.query.days, 1, 365, 30);
    const row = await db.query(`select
        (select coalesce(sum(events), 0)::int from ${TEL_ALL} t where t.name = 'page_view') as "pageViews",
        (select coalesce(sum(events), 0)::int from ${TEL_ALL} t where t.name = 'plan_view') as "planViews",
        (select coalesce(sum(events), 0)::int from ${TEL_ALL} t where t.name = 'ai_open') as "aiOpens",
        (select coalesce(sum(events), 0)::int from ${TEL_ALL} t where t.name = 'signup_start') as "signupStarts",
        (select count(*)::int from users where created_at > now() - make_interval(days => $1::int)) as signups,
        (select count(*)::int from profiles p join users u on u.id = p.user_id where p.onboarded_at is not null and u.created_at > now() - make_interval(days => $1::int)) as onboarded`, [days]);
    res.json({ days, ...row[0], notes: ["Page views, plan views and AI opens are counted from browser events; sign-ups and onboarding come from the database."] });
  });

  app.get("/api/admin/telemetry/pageviews", ...admin, async (req, res) => {
    const days = clampInt(req.query.days, 1, 365, 30);
    const byRoute = await db.query(`select route, sum(events)::int as views from ${TEL_ALL} t where t.name = 'page_view' group by route order by views desc`, [days]);
    const byDay = await db.query(`select to_char(day, 'YYYY-MM-DD') as day, sum(events)::int as views from ${TEL_ALL} t where t.name = 'page_view' group by day order by day`, [days]);
    res.json({ days, byRoute, byDay });
  });

  app.get("/api/admin/telemetry/buttons", ...admin, async (req, res) => {
    const days = clampInt(req.query.days, 1, 365, 30);
    const rows = await db.query(`select el, route, sum(events)::int as clicks from ${TEL_ALL} t where t.name = 'click' and el <> '' group by el, route order by clicks desc limit 50`, [days]);
    res.json({ days, rows });
  });

  // ---------- Sign-in log (full IP: admin only) ----------
  app.get("/api/admin/telemetry/signins", ...admin, async (req, res) => {
    const limit = clampInt(req.query.limit, 1, 500, 100);
    const rows = await db.query(`select s.created_at as "createdAt", s.outcome, s.method, s.reason, s.ip, s.browser, s.os, s.user_id as "userId", u.email
      from signin_log s left join users u on u.id = s.user_id order by s.created_at desc limit ${limit}`);
    res.json({ rows, notes: ["Full IP addresses are shown here only. Kept 180 days."] });
  });

  // ---------- AI usage and cost ----------
  app.get("/api/admin/telemetry/ai", ...admin, async (req, res) => {
    const days = clampInt(req.query.days, 1, 365, 30);
    const byDay = await db.query(`select to_char(day, 'YYYY-MM-DD') as day, sum(calls)::int as calls, sum(tokens_in)::bigint::text as "tokensIn",
        sum(tokens_out)::bigint::text as "tokensOut", sum(cost_paise)::bigint::text as "costPaise" from ${AI_ALL} a group by day order by day`, [days]);
    const byFeature = await db.query(`select feature, sum(calls)::int as calls, sum(tokens_in + tokens_out)::bigint::text as tokens, sum(cost_paise)::bigint::text as "costPaise"
      from ${AI_ALL} a group by feature order by sum(cost_paise) desc`, [days]);
    const byUser = await db.query(`select u.email, a.user_id as "userId", sum(a.calls)::int as calls, sum(a.tokens_in + a.tokens_out)::bigint::text as tokens, sum(a.cost_paise)::bigint::text as "costPaise"
      from ${AI_ALL} a left join users u on u.id = a.user_id group by u.email, a.user_id order by sum(a.cost_paise) desc limit 50`, [days]);
    res.json({ days, byDay, byFeature, byUser, notes: ["Cost is the estimate in paise (1/100 rupee) from the model's price and the tokens used."] });
  });

  // ---------- CSV export (formula-safe through toCsv) ----------
  app.get("/api/admin/telemetry/export.csv", ...admin, async (req, res) => {
    const table = String(req.query.table ?? "");
    const days = clampInt(req.query.days, 1, 365, 30);
    let headers: string[];
    let rows: unknown[][];
    if (table === "signins") {
      const r = await db.query(`select s.created_at, s.outcome, s.method, s.reason, s.ip, s.browser, s.os, u.email
        from signin_log s left join users u on u.id = s.user_id order by s.created_at desc limit 10000`);
      headers = ["created_at_utc", "outcome", "method", "reason", "ip", "browser", "os", "email"];
      rows = r.map((x) => { const y = x as Record<string, unknown>; return [y.created_at, y.outcome, y.method, y.reason, y.ip, y.browser, y.os, y.email]; });
    } else if (table === "ai") {
      const r = await db.query(`select to_char(day, 'YYYY-MM-DD') as day, feature, sum(calls)::int as calls, sum(tokens_in)::bigint as tokens_in, sum(tokens_out)::bigint as tokens_out, sum(cost_paise)::bigint as cost_paise
        from ${AI_ALL} a group by day, feature order by day, feature`, [days]);
      headers = ["day", "feature", "calls", "tokens_in", "tokens_out", "cost_rupees"];
      rows = r.map((x) => { const y = x as Record<string, unknown>; return [y.day, y.feature, y.calls, y.tokens_in, y.tokens_out, (Number(y.cost_paise) / 100).toFixed(2)]; });
    } else if (table === "events") {
      const r = await db.query(`select to_char(day, 'YYYY-MM-DD') as day, name, el, route, signed_in, events from ${TEL_ALL} t order by day, name, el, route`, [days]);
      headers = ["day", "name", "el", "route", "signed_in", "events"];
      rows = r.map((x) => { const y = x as Record<string, unknown>; return [y.day, y.name, y.el, y.route, y.signed_in, y.events]; });
    } else {
      res.status(400).json({ error: "unknown_table", tables: ["signins", "ai", "events"] });
      return;
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="telemetry-${table}.csv"`);
    res.send(toCsv(headers, rows));
  });

}

