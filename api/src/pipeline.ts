import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { Billing } from "./billing.js";
import { LIVE_SQL } from "./billing.js";
import { resolveLocation, type Scope } from "./geo.js";
import { detectJobType, scoreMatch, type JobType, type LookingFor, type MatchJob, type MatchProfile } from "./match.js";
import { PLANS, STORE_MIN_SCORE, type PlanId } from "./plans.js";
import { fetchSource, safeJobUrl, type RawJob, type SourceRow } from "./sources.js";
import type { Notifier } from "./notify.js";

/**
 * The background worker. One "tick" runs every minute and does, in order:
 *   1. poll a few job sources that are due (each source is polled every 15-30 minutes, not every minute)
 *   2. score the new jobs against every active subscriber (country, job type and role rules apply)
 *   3. send instant alerts and the morning summary (notify.ts)
 *   4. housekeeping (expire plans, retire old jobs)
 */

const SOURCES_PER_TICK = 4;
const MATCH_WINDOW_DAYS = 21; // jobs posted longer ago than this are not worth alerting on

type JobRow = {
  id: string; title: string; company: string; location: string; remote: boolean; description: string; posted_at: Date | null;
  countries: string[]; scope: Scope; job_type: JobType;
};
export type Subscriber = { user_id: string; plan: PlanId; profile: MatchProfile; headline: string };

/** The stored row as the matcher sees it. */
export const toMatchJob = (j: JobRow): MatchJob => ({
  title: j.title, company: j.company, location: j.location, remote: j.remote, countries: j.countries ?? [], scope: j.scope, jobType: j.job_type, description: j.description,
});

export type ProfileRow = {
  user_id?: string; roles: string[]; skills: string[]; locations: string[]; remote_ok: boolean; experience_years: number;
  home_country: string; work_countries: string[]; needs_sponsorship: boolean; looking_for: LookingFor; headline?: string;
};

/** The matcher's profile from a profile row. Roles are capped by the plan (Basic 1, Plus 3). */
export function profileFromRow(r: ProfileRow, plan?: PlanId): MatchProfile {
  const workCountries = r.work_countries?.length ? r.work_countries : r.home_country ? [r.home_country] : [];
  return {
    roles: plan ? r.roles.slice(0, PLANS[plan].maxRoles) : r.roles,
    skills: r.skills, locations: r.locations, remoteOk: r.remote_ok, experienceYears: Number(r.experience_years),
    workCountries, homeCountry: r.home_country || undefined, needsSponsorship: r.needs_sponsorship, lookingFor: r.looking_for,
  };
}

export type Pipeline = ReturnType<typeof createPipeline>;

export function createPipeline(cfg: Config, db: Db, billing: Billing, notifier: Notifier) {
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  let ticks = 0;

  const subscriberSql = (where: string) => `
    select p.user_id, s.plan, p.roles, p.skills, p.locations, p.remote_ok, p.experience_years::float8 as experience_years, p.headline,
      p.home_country, p.work_countries, p.needs_sponsorship, p.looking_for
    from profiles p
    join lateral (select plan from subscriptions where user_id = p.user_id and ${LIVE_SQL} order by current_period_end desc limit 1) s on true
    where p.onboarded_at is not null and p.got_job_at is null ${where}`;
  type SubRow = ProfileRow & { user_id: string; plan: PlanId; headline: string };
  const toSubscriber = (r: SubRow): Subscriber => ({ user_id: r.user_id, plan: r.plan, headline: r.headline, profile: profileFromRow(r, r.plan) });

  async function saveMatches(userId: string, rows: { jobId: string; score: number; reasons: string[] }[]) {
    if (!rows.length) return 0;
    const res = await db.query(
      `insert into matches (user_id, job_id, score, reasons)
       select $1::uuid, j, s, string_to_array(r, E'\\x1f') from unnest($2::uuid[], $3::int[], $4::text[]) as t(j, s, r)
       on conflict (user_id, job_id) do nothing returning id`,
      [userId, rows.map((r) => r.jobId), rows.map((r) => r.score), rows.map((r) => r.reasons.join("\x1f"))]);
    return res.length;
  }

  /** Stores jobs from one poll. Countries, scope and job type are resolved here. Returns the rows that are new to us. */
  async function upsertJobs(sourceId: string, jobs: RawJob[]): Promise<JobRow[]> {
    const fresh: JobRow[] = [];
    for (let i = 0; i < jobs.length; i += 100) {
      const c = jobs.slice(i, i + 100).map((j) => {
        const geo = resolveLocation(j.location);
        // Remote jobs with no place given are "unknown" rather than worldwide: we will not guess.
        return { j, geo, jobType: detectJobType(j.title, j.employmentType ?? "") };
      });
      const rows = await db.query<JobRow & { inserted: boolean }>(
        `insert into jobs (source_id, external_id, company, title, location, remote, countries, location_scope, job_type, url, description, salary, posted_at)
         select $1::uuid, t.ext, t.comp, t.title, t.loc, t.rem, string_to_array(t.cc, ','), t.scope, t.jt, t.url, t.descr, t.sal, t.posted
         from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::bool[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::timestamptz[])
           as t(ext, comp, title, loc, rem, cc, scope, jt, url, descr, sal, posted)
         on conflict (source_id, external_id) do update set last_seen_at = now(), active = true, countries = excluded.countries,
           location_scope = excluded.location_scope, job_type = excluded.job_type
         returning id, title, company, location, remote, description, posted_at, countries, location_scope as scope, job_type, (xmax = 0) as inserted`,
        [sourceId,
          c.map((x) => x.j.externalId.slice(0, 200)), c.map((x) => x.j.company.slice(0, 200)), c.map((x) => x.j.title.slice(0, 300)), c.map((x) => x.j.location.slice(0, 300)),
          c.map((x) => x.j.remote), c.map((x) => x.geo.countries.join(",")), c.map((x) => x.geo.scope), c.map((x) => x.jobType),
          c.map((x) => safeJobUrl(x.j.url).slice(0, 1000)), c.map((x) => x.j.description), c.map((x) => x.j.salary ?? null), c.map((x) => x.j.postedAt ?? null)]);
      fresh.push(...rows.filter((r) => r.inserted));
    }
    return fresh;
  }

  async function pollSource(s: SourceRow & { interval_min: number }): Promise<JobRow[]> {
    const started = new Date();
    try {
      const { total, jobs } = await fetchSource(s, cfg);
      const fresh = await upsertJobs(s.id, jobs);
      // Board sources list everything that is open, so anything we did not see has closed. Search sources only return recent results.
      if (!["remotive", "jobicy", "himalayas"].includes(s.kind) && total > 0) {
        await db.query("update jobs set active = false where source_id = $1 and active and last_seen_at < $2", [s.id, started]);
      }
      await db.query("update sources set last_polled_at = now(), last_ok_at = now(), fail_count = 0, last_error = null, last_count = $2 where id = $1", [s.id, jobs.length]);
      return fresh;
    } catch (e) {
      // Back off: a failing source is retried less and less often, and switched off after 30 failures in a row.
      await db.query("update sources set last_polled_at = now(), fail_count = fail_count + 1, last_error = $2, enabled = (fail_count + 1 < 30) where id = $1", [s.id, (e as Error).message.slice(0, 300)]);
      return [];
    }
  }

  async function matchNewJobs(jobs: JobRow[]) {
    const cutoff = Date.now() - MATCH_WINDOW_DAYS * 86_400_000;
    const recent = jobs.filter((j) => !j.posted_at || j.posted_at.getTime() > cutoff);
    if (!recent.length) return 0;
    const subs = (await db.query<SubRow>(subscriberSql(""))).map(toSubscriber);
    let made = 0;
    for (const s of subs) {
      const rows = [];
      for (const j of recent) {
        const m = scoreMatch(s.profile, toMatchJob(j));
        if (m && m.score >= STORE_MIN_SCORE) rows.push({ jobId: j.id, score: m.score, reasons: m.reasons });
      }
      made += await saveMatches(s.user_id, rows);
    }
    return made;
  }

  /**
   * Scores recent jobs for one user. Used right after sign-up or a profile change so the dashboard is not empty,
   * and by the supply preview (save: false). The profile argument overrides the stored one.
   */
  async function backfillUser(userId: string, opts: { days?: number; save?: boolean; profile?: MatchProfile } = {}) {
    let profile = opts.profile;
    if (!profile) {
      const r = (await db.query<SubRow>(subscriberSql("and p.user_id = $1"), [userId]))[0];
      if (!r) return [];
      profile = toSubscriber(r).profile;
    }
    const found: { jobId: string; score: number; reasons: string[]; title: string; company: string; location: string; scope: Scope; countries: string[] }[] = [];
    let after = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    for (;;) {
      const batch = await db.query<JobRow>(
        `select id, title, company, location, remote, description, posted_at, countries, location_scope as scope, job_type from jobs
         where active and first_seen_at > now() - make_interval(days => $1) and coalesce(posted_at, first_seen_at) > now() - make_interval(days => $3) and id < $2
         order by id desc limit 400`, [opts.days ?? 14, after, MATCH_WINDOW_DAYS]);
      if (!batch.length) break;
      after = batch[batch.length - 1].id;
      for (const j of batch) {
        const m = scoreMatch(profile, toMatchJob(j));
        if (m && m.score >= STORE_MIN_SCORE) found.push({ jobId: j.id, score: m.score, reasons: m.reasons, title: j.title, company: j.company, location: j.location, scope: j.scope, countries: j.countries });
      }
    }
    found.sort((a, b) => b.score - a.score);
    if (opts.save !== false) await saveMatches(userId, found.slice(0, 60));
    return found;
  }

  async function tick() {
    if (running) return;
    running = true;
    ticks++;
    try {
      if (cfg.ingestEnabled) {
        const due = await db.query<SourceRow & { interval_min: number }>(
          `select id, kind, token, company, interval_min from sources
           where enabled and (last_polled_at is null or last_polled_at < now() - make_interval(mins => interval_min * power(2, least(fail_count, 5))::int))
           order by last_polled_at asc nulls first limit $1`, [SOURCES_PER_TICK]);
        const fresh: JobRow[] = [];
        for (const s of due) fresh.push(...(await pollSource(s)));
        if (fresh.length) await matchNewJobs(fresh);
      }
      await notifier.runInstant();
      await notifier.runEmailBundles();
      await notifier.runDigests();
      if (ticks % 10 === 0) {
        await billing.expireEnded();
        // Keep any job someone was matched to: matches and tailored resumes cascade-delete with the job.
        await db.query("delete from jobs where not active and last_seen_at < now() - interval '30 days' and not exists (select 1 from matches m where m.job_id = jobs.id)");
        await db.query("update jobs set active = false where active and last_seen_at < now() - interval '10 days'");
        await db.query("delete from webhook_events where received_at < now() - interval '60 days'");
        await db.query("delete from email_challenges where created_at < now() - interval '2 days'");
        await db.query("delete from ai_ledger where created_at < now() - interval '120 days' and status <> 'reserved'");
      }
    } catch (e) {
      console.error("pipeline tick failed:", e);
    } finally {
      running = false;
    }
  }

  return {
    tick,
    backfillUser,
    start() {
      timer = setInterval(() => void tick(), 60_000);
      setTimeout(() => void tick(), 5_000);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}
