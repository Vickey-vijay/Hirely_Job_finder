import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { Mailer } from "./mailer.js";
import { LIVE_SQL } from "./billing.js";
import { createTelegram, escHtml, type Telegram, type TelegramOptions } from "./telegram.js";
import { DIGEST_MAX_JOBS, NOTIFY_MIN_SCORE, PLANS, type PlanId } from "./plans.js";
import { localDay, morningSlot } from "./time.js";

/**
 * Alerts. Two kinds of message:
 *   telegram  each new match that qualifies (score 6+, known location) goes out at once. No daily limit unless the
 *             person sets one. Sends are paced per chat, and a 429 from Telegram is retried after the wait it asks for.
 *   email     one summary a day, at 09:00 in the person's own time zone, listing the new matches from the past 24 hours
 *             (up to DIGEST_MAX_JOBS, then "and N more in your dashboard"). No email on a day with no new match.
 *
 * Rules shared by both:
 *   - a job with unknown location scope is shown on the dashboard but never alerted;
 *   - a job is logged per channel in alert_log, so nothing is sent twice on the same channel.
 */

export type AlertItem = { matchId: string; score: number; title: string; company: string; location: string; url: string; why: string | null };
type Target = {
  user_id: string; name: string; email: string; plan: PlanId; email_digest: boolean; max_alerts_per_day: number | null;
  telegram_chat_id: string | null; telegram_alerts: boolean; last_digest_at: Date | null; timezone: string;
};

/** Most Telegram messages one person can get in a single pass of the scheduler (one minute). Keeps a backlog spread out. */
const TELEGRAM_PASS_LIMIT = 50;
const DAY_MS = 24 * 3_600_000;

const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type Notifier = ReturnType<typeof createNotifier>;

export function createNotifier(cfg: Config, db: Db, mailer: Mailer, fetchImpl: typeof fetch = fetch, tgOptions: TelegramOptions = {}) {
  const telegram: Telegram = createTelegram(cfg, db, fetchImpl, tgOptions);

  const record = (userId: string, channel: string, kind: string, ok: boolean, count: number, info: string) =>
    db.query("insert into notifications (user_id, channel, kind, status, error, provider_id, job_count) values ($1,$2,$3,$4,$5,$6,$7)", [userId, channel, kind, ok ? "sent" : "failed", ok ? null : info.slice(0, 500), ok ? info : null, count]);

  /** Records a successful send: counts against the Telegram daily limit and shows in the log. */
  const logSent = (userId: string, matchId: string, channel: string, kind: "instant", day: string) =>
    db.query("insert into alert_log (user_id, match_id, channel, kind, local_day) values ($1,$2,$3,$4,$5) on conflict do nothing", [userId, matchId, channel, kind, day]);

  /** Jobs sent instantly today in the user's local day (each job counts once). */
  async function instantToday(userId: string, day: string): Promise<number> {
    const r = await db.query<{ n: string }>("select count(distinct match_id)::text as n from alert_log where user_id = $1 and kind = 'instant' and local_day = $2", [userId, day]);
    return Number(r[0]?.n ?? 0);
  }

  /** New strong matches not yet sent on this channel. Unknown-location jobs are never alerted. */
  const pending = (userId: string, channel: "telegram", limit: number) =>
    db.query<AlertItem>(
      `select m.id as "matchId", m.score, j.title, j.company, j.location, j.url, m.why
       from matches m join jobs j on j.id = m.job_id
       where m.user_id = $1 and m.status = 'new' and m.score >= $2 and j.active and j.location_scope <> 'unknown'
         and m.created_at > now() - interval '4 days'
         and not exists (select 1 from alert_log a where a.match_id = m.id and a.channel = $3 and a.kind = 'instant')
       order by m.score desc, m.created_at desc limit $4`, [userId, NOTIFY_MIN_SCORE, channel, limit]);

  /** One job on Telegram. A failure is logged and the job is tried again on the next pass. */
  async function deliverTelegram(t: Target, i: AlertItem, day: string) {
    try {
      const why = i.why ? `\n${escHtml(i.why)}` : "";
      await telegram.sendMessage(t.telegram_chat_id!, `<b>Match ${i.score}/10</b>\n<b>${escHtml(i.title)}</b> at ${escHtml(i.company)}\n${escHtml(i.location || "not stated")}${why}\n<a href="${escHtml(i.url)}">View and apply</a>`);
      await logSent(t.user_id, i.matchId, "telegram", "instant", day);
      await record(t.user_id, "telegram", "instant", true, 1, "");
      await db.query("update matches set notified_at = coalesce(notified_at, now()) where id = $1", [i.matchId]);
    } catch (e) { await record(t.user_id, "telegram", "instant", false, 1, (e as Error).message); }
  }

  const TARGET_SQL = `select u.id as user_id, u.name, u.email, s.plan, p.email_digest, p.max_alerts_per_day,
      p.telegram_chat_id::text as telegram_chat_id, p.telegram_alerts, p.last_digest_at, p.timezone
    from users u join profiles p on p.user_id = u.id
    join lateral (select plan from subscriptions where user_id = u.id and ${LIVE_SQL} order by current_period_end desc limit 1) s on true
    where p.onboarded_at is not null and not p.alerts_paused and p.got_job_at is null`;

  /** The daily summary: the same wording for the email body and its plain-text part. */
  function summaryEmail(t: Target, items: AlertItem[], total: number) {
    const more = total - items.length;
    const n = total;
    const intro = `${n === 1 ? "here is a new match from the last 24 hours" : `here are ${n} new matches from the last 24 hours`}:`;
    const settings = `${cfg.appUrl}/settings`;
    const subject = `${n} new match${n === 1 ? "" : "es"} today, best fit ${items[0].score}/10`;
    const moreLine = more > 0 ? `and ${more} more in your dashboard` : "";
    const text = `Hi ${firstName(t.name)}, ${intro}\n\n${items.map((i, k) => `${k + 1}. ${i.title} at ${i.company} (${i.location || "not stated"}) - fit ${i.score}/10\n${i.url}`).join("\n\n")}\n\n${moreLine ? moreLine + "\n\n" : ""}Open your dashboard: ${cfg.appUrl}/jobs\n\nChange or turn off this summary in Settings: ${settings}`;
    const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;color:#12263f"><p>Hi ${esc(firstName(t.name))},</p><p>${esc(intro)}</p>${items.map((i) => `<div style="border:1px solid #dbe3ee;border-radius:12px;padding:14px;margin:10px 0"><b>${esc(i.title)}</b><br><span style="color:#51647c">${esc(i.company)} · ${esc(i.location || "not stated")}</span><br><span style="color:#0b7a55;font-weight:600">Fit ${i.score}/10</span>${i.why ? `<br><span style="color:#51647c">${esc(i.why)}</span>` : ""}<br><a href="${esc(i.url)}" style="color:#1d4ed8">View and apply</a></div>`).join("")}${moreLine ? `<p>${esc(moreLine)}</p>` : ""}<p><a href="${cfg.appUrl}/jobs" style="color:#1d4ed8">Open your dashboard</a></p><p style="color:#8494a8;font-size:12px">You get one summary a day because you use ${esc(cfg.business.name)}. <a href="${esc(settings)}" style="color:#8494a8">Change or turn off this summary in Settings</a>.</p></div>`;
    return { subject, text, html };
  }

  return {
    telegram,

    /**
     * Telegram, immediate: every qualifying new match goes out on the next pass (the scheduler runs each minute).
     * The daily limit applies only when the person has set one. Returns the number of messages sent.
     */
    async runInstant(now = new Date()): Promise<number> {
      if (!telegram.enabled) return 0;
      let sent = 0;
      for (const t of await db.query<Target>(`${TARGET_SQL} and p.telegram_chat_id is not null and p.telegram_alerts`)) {
        const day = localDay(now, t.timezone);
        let room = TELEGRAM_PASS_LIMIT;
        if (t.max_alerts_per_day !== null) room = Math.min(room, t.max_alerts_per_day - (await instantToday(t.user_id, day)));
        if (room <= 0) continue;
        for (const i of await pending(t.user_id, "telegram", room)) {
          await deliverTelegram(t, i, day);
          sent++;
        }
      }
      return sent;
    },

    /**
     * The daily summary email, at 09:00 in each person's time zone. Exactly one per local day, and only when there is
     * at least one new match in the 24 hours before that 09:00 slot. Slots are back to back, so no match is listed twice.
     */
    async runDigests(now = new Date()): Promise<number> {
      let sent = 0;
      for (const t of await db.query<Target>(`${TARGET_SQL} and p.email_digest`)) {
        const slot = morningSlot(t.last_digest_at, now, t.timezone);
        if (!slot) continue;
        // Marked as handled before anything is sent, so a slow mail server cannot cause a second email today.
        await db.query("update profiles set last_digest_at = $2 where user_id = $1", [t.user_id, now]);
        if (!mailer.enabled) continue;
        const from = new Date(slot.getTime() - DAY_MS);
        const to = slot;
        const window = `m.user_id = $1 and m.status = 'new' and m.score >= $2 and j.active and j.location_scope <> 'unknown' and m.created_at >= $3 and m.created_at < $4`;
        const total = Number((await db.query<{ n: string }>(`select count(*)::text as n from matches m join jobs j on j.id = m.job_id where ${window}`, [t.user_id, NOTIFY_MIN_SCORE, from, to]))[0]?.n ?? 0);
        if (total === 0) continue; // nothing new: stay quiet rather than send filler
        const items = await db.query<AlertItem>(
          `select m.id as "matchId", m.score, j.title, j.company, j.location, j.url, m.why
           from matches m join jobs j on j.id = m.job_id where ${window}
           order by m.score desc, m.created_at desc limit $5`, [t.user_id, NOTIFY_MIN_SCORE, from, to, DIGEST_MAX_JOBS]);
        const mail = summaryEmail(t, items, total);
        try {
          await mailer.send(t.email, mail.subject, mail.text, mail.html);
          await record(t.user_id, "email", "digest", true, total, "");
          sent++;
        } catch (e) { await record(t.user_id, "email", "digest", false, total, (e as Error).message); }
      }
      return sent;
    },

    /** Confirmation right after a plan starts. */
    async welcome(userId: string) {
      const t = (await db.query<{ name: string; email: string; plan: PlanId }>(
        `select u.name, u.email, s.plan from users u join lateral (select plan from subscriptions where user_id = u.id and ${LIVE_SQL} order by current_period_end desc limit 1) s on true where u.id = $1`, [userId]))[0];
      if (!t || !mailer.enabled) return;
      const text = `Your ${PLANS[t.plan].name} plan is active. We are now watching for jobs that fit your profile. Telegram alerts come as soon as a match qualifies, and you get one email summary a day.\n\nDashboard: ${cfg.appUrl}/dashboard`;
      try { await mailer.send(t.email, `${cfg.business.name}: your ${PLANS[t.plan].name} plan is active`, `Hi ${firstName(t.name)},\n\n${text}`); } catch { /* not critical */ }
    },
  };
}
