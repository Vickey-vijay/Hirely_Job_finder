import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { Mailer } from "./mailer.js";
import { LIVE_SQL } from "./billing.js";
import { createTelegram, escHtml, type Telegram } from "./telegram.js";
import { DIGEST_MAX_JOBS, EMAIL_BUNDLE_MINUTES, NOTIFY_MIN_SCORE, PLANS, type PlanId } from "./plans.js";
import { localDay, morningSlot, previousLocalDay } from "./time.js";

/**
 * Alerts. Three kinds of message:
 *   telegram  a new match scoring 6+ goes out at once (Telegram is free and immediate).
 *   email     new matches are bundled: at most one email every 2 hours, listing everything not yet emailed.
 *   summary   one email at 09:00 in the user's own time zone with yesterday's best matches (max 5).
 *
 * Rules shared by all of them:
 *   - a job with unknown location scope is shown on the dashboard but never alerted;
 *   - each user gets at most their daily limit per local day; a job counts once, whatever the channel;
 *   - a job is logged per channel in alert_log, so nothing is sent twice on the same channel.
 */

export type AlertItem = { matchId: string; score: number; title: string; company: string; location: string; url: string; why: string | null };
type Target = {
  user_id: string; name: string; email: string; plan: PlanId; email_instant: boolean; email_digest: boolean; max_alerts_per_day: number;
  telegram_chat_id: string | null; telegram_alerts: boolean; last_digest_at: Date | null; last_email_alert_at: Date | null; timezone: string;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const line = (i: AlertItem, n: number) => `${n}. ${i.title} at ${i.company} (${i.location || "not stated"}) - fit ${i.score}/10\n${i.url}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type Notifier = ReturnType<typeof createNotifier>;

export function createNotifier(cfg: Config, db: Db, mailer: Mailer, fetchImpl: typeof fetch = fetch) {
  const telegram: Telegram = createTelegram(cfg, db, fetchImpl);

  const record = (userId: string, channel: string, kind: string, ok: boolean, count: number, info: string) =>
    db.query("insert into notifications (user_id, channel, kind, status, error, provider_id, job_count) values ($1,$2,$3,$4,$5,$6,$7)", [userId, channel, kind, ok ? "sent" : "failed", ok ? null : info.slice(0, 500), ok ? info : null, count]);

  /** Records a successful send: counts against the daily limit and shows in the log. */
  const logSent = (userId: string, matchId: string, channel: string, kind: "instant" | "resume", day: string) =>
    db.query("insert into alert_log (user_id, match_id, channel, kind, local_day) values ($1,$2,$3,$4,$5) on conflict do nothing", [userId, matchId, channel, kind, day]);

  /** Jobs sent instantly today in the user's local day (each job counts once). */
  async function instantToday(userId: string, day: string): Promise<number> {
    const r = await db.query<{ n: string }>("select count(distinct match_id)::text as n from alert_log where user_id = $1 and kind = 'instant' and local_day = $2", [userId, day]);
    return Number(r[0]?.n ?? 0);
  }

  /** New strong matches not yet sent on this channel. Unknown-location jobs are never alerted. */
  const pending = (userId: string, channel: "telegram" | "email", limit: number) =>
    db.query<AlertItem>(
      `select m.id as "matchId", m.score, j.title, j.company, j.location, j.url, m.why
       from matches m join jobs j on j.id = m.job_id
       where m.user_id = $1 and m.status = 'new' and m.score >= $2 and j.active and j.location_scope <> 'unknown'
         and m.created_at > now() - interval '4 days'
         and not exists (select 1 from alert_log a where a.match_id = m.id and a.channel = $3 and a.kind = 'instant')
       order by m.score desc, m.created_at desc limit $4`, [userId, NOTIFY_MIN_SCORE, channel, limit]);

  function listText(t: Target, items: AlertItem[], intro: string) {
    return `Hi ${firstName(t.name)}, ${intro}\n\n${items.map((i, n) => line(i, n + 1)).join("\n\n")}\n\nAll matches: ${cfg.appUrl}/matches`;
  }

  function emailHtml(t: Target, items: AlertItem[], intro: string) {
    return `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;color:#12263f"><p>Hi ${esc(firstName(t.name))},</p><p>${esc(intro)}</p>${items.map((i) => `<div style="border:1px solid #dbe3ee;border-radius:12px;padding:14px;margin:10px 0"><b>${esc(i.title)}</b><br><span style="color:#51647c">${esc(i.company)} · ${esc(i.location || "not stated")}</span><br><span style="color:#0b7a55;font-weight:600">Fit ${i.score}/10</span>${i.why ? `<br><span style="color:#51647c">${esc(i.why)}</span>` : ""}<br><a href="${esc(i.url)}" style="color:#1d4ed8">View and apply</a></div>`).join("")}<p><a href="${cfg.appUrl}/matches" style="color:#1d4ed8">Open all your matches</a></p><p style="color:#8494a8;font-size:12px">You get this because you subscribed to ${esc(cfg.business.name)} alerts. Turn email alerts off in Settings. Got a job? Tell us in Settings and we stop your renewal.</p></div>`;
  }

  /** One job on Telegram, immediately. */
  async function deliverTelegram(t: Target, i: AlertItem, day: string) {
    try {
      const why = i.why ? `\n${escHtml(i.why)}` : "";
      await telegram.sendMessage(t.telegram_chat_id!, `<b>Match ${i.score}/10</b>\n<b>${escHtml(i.title)}</b> at ${escHtml(i.company)}\n${escHtml(i.location || "not stated")}${why}\n<a href="${escHtml(i.url)}">View and apply</a>`);
      await logSent(t.user_id, i.matchId, "telegram", "instant", day);
      await record(t.user_id, "telegram", "instant", true, 1, "");
      await db.query("update matches set notified_at = coalesce(notified_at, now()) where id = $1", [i.matchId]);
    } catch (e) { await record(t.user_id, "telegram", "instant", false, 1, (e as Error).message); }
  }

  const TARGET_SQL = `select u.id as user_id, u.name, u.email, s.plan, p.email_instant, p.email_digest, p.max_alerts_per_day,
      p.telegram_chat_id::text as telegram_chat_id, p.telegram_alerts, p.last_digest_at, p.last_email_alert_at, p.timezone
    from users u join profiles p on p.user_id = u.id
    join lateral (select plan from subscriptions where user_id = u.id and ${LIVE_SQL} order by current_period_end desc limit 1) s on true
    where p.onboarded_at is not null and not p.alerts_paused and p.got_job_at is null`;

  return {
    telegram,

    /** Telegram, immediate: up to each user's remaining daily limit. Returns the number of jobs sent. */
    async runInstant(now = new Date()): Promise<number> {
      if (!telegram.enabled) return 0;
      let sent = 0;
      for (const t of await db.query<Target>(`${TARGET_SQL} and p.telegram_chat_id is not null and p.telegram_alerts`)) {
        const day = localDay(now, t.timezone);
        const room = t.max_alerts_per_day - (await instantToday(t.user_id, day));
        if (room <= 0) continue;
        for (const i of await pending(t.user_id, "telegram", room)) {
          await deliverTelegram(t, i, day);
          sent++;
        }
      }
      return sent;
    },

    /** Email, bundled: at most one email every EMAIL_BUNDLE_MINUTES per person, listing everything not yet emailed. */
    async runEmailBundles(now = new Date()): Promise<number> {
      if (!mailer.enabled) return 0;
      let sent = 0;
      for (const t of await db.query<Target>(`${TARGET_SQL} and p.email_instant`)) {
        if (t.last_email_alert_at && now.getTime() - new Date(t.last_email_alert_at).getTime() < EMAIL_BUNDLE_MINUTES * 60_000) continue;
        const day = localDay(now, t.timezone);
        const room = t.max_alerts_per_day - (await instantToday(t.user_id, day));
        if (room <= 0) continue;
        const items = await pending(t.user_id, "email", room);
        if (!items.length) continue;
        const n = items.length;
        const intro = n === 1 ? "a new job matched your profile:" : `${n} new jobs matched your profile:`;
        try {
          await mailer.send(t.email, `${n === 1 ? "New match" : `${n} new matches`} (best fit ${items[0].score}/10): ${items[0].title} at ${items[0].company}`, listText(t, items, intro), emailHtml(t, items, intro));
          for (const i of items) {
            await logSent(t.user_id, i.matchId, "email", "instant", day);
            await db.query("update matches set notified_at = coalesce(notified_at, now()) where id = $1", [i.matchId]);
          }
          await record(t.user_id, "email", "instant", true, n, "");
          await db.query("update profiles set last_email_alert_at = $2 where user_id = $1", [t.user_id, now]);
          sent += n;
        } catch (e) { await record(t.user_id, "email", "instant", false, n, (e as Error).message); }
      }
      return sent;
    },

    /** The morning summary at 09:00 in each user's own time zone: yesterday's best matches, by email. */
    async runDigests(now = new Date()): Promise<number> {
      let sent = 0;
      for (const t of await db.query<Target>(`${TARGET_SQL} and p.email_digest`)) {
        if (!morningSlot(t.last_digest_at, now, t.timezone)) continue;
        await db.query("update profiles set last_digest_at = $2 where user_id = $1", [t.user_id, now]);
        if (!mailer.enabled) continue;
        const { from, to } = previousLocalDay(now, t.timezone);
        const items = await db.query<AlertItem>(
          `select m.id as "matchId", m.score, j.title, j.company, j.location, j.url, m.why
           from matches m join jobs j on j.id = m.job_id
           where m.user_id = $1 and m.status = 'new' and m.score >= $2 and j.active and j.location_scope <> 'unknown' and m.created_at >= $3 and m.created_at < $4
           order by m.score desc, m.created_at desc limit $5`, [t.user_id, NOTIFY_MIN_SCORE, from, to, DIGEST_MAX_JOBS]);
        if (!items.length) continue; // nothing good yesterday: stay quiet rather than send filler
        const n = items.length;
        const intro = `${n === 1 ? "here is your best match from yesterday" : `here are your ${n} best matches from yesterday`}:`;
        try {
          await mailer.send(t.email, `${n} best match${n === 1 ? "" : "es"} from yesterday, best fit ${items[0].score}/10`, listText(t, items, intro), emailHtml(t, items, intro));
          await record(t.user_id, "email", "digest", true, n, "");
          sent++;
        } catch (e) { await record(t.user_id, "email", "digest", false, n, (e as Error).message); }
      }
      return sent;
    },

    /** Confirmation right after a plan starts. */
    async welcome(userId: string) {
      const t = (await db.query<{ name: string; email: string; plan: PlanId }>(
        `select u.name, u.email, s.plan from users u join lateral (select plan from subscriptions where user_id = u.id and ${LIVE_SQL} order by current_period_end desc limit 1) s on true where u.id = $1`, [userId]))[0];
      if (!t || !mailer.enabled) return;
      const text = `Your ${PLANS[t.plan].name} plan is active. We are now watching for jobs that fit your profile and will only send the ones worth applying to.\n\nDashboard: ${cfg.appUrl}/dashboard`;
      try { await mailer.send(t.email, `${cfg.business.name}: your ${PLANS[t.plan].name} plan is active`, `Hi ${firstName(t.name)},\n\n${text}`); } catch { /* not critical */ }
    },
  };
}
