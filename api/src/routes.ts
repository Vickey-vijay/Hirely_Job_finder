import { salaryCurrency } from "./intake/questions.js";
import { isComplete, loadContext, syncAnswers } from "./intake/service.js";
import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { mockPaymentsFor, type Config } from "./config.js";
import type { Db } from "./db.js";
import type { Billing, SubRow } from "./billing.js";
import type { Notifier } from "./notify.js";
import type { Pipeline } from "./pipeline.js";
import { profileFromRow, type ProfileRow } from "./pipeline.js";
import { AI_CAPS, clampAlertsPerDay, isPlanId, PLAN_ORDER, PLANS, STORE_MIN_SCORE } from "./plans.js";
import { runAi } from "./ai-run.js";
import { buildResumeDocx, resumeFileName } from "./resume-docx.js";
import { extractResumeText, MAX_RESUME_BYTES } from "./resume.js";
import { mergeAiRead, parseResume } from "./intake/parse.js";
import { SOURCE_KINDS } from "./sources.js";
import { CITIES, DOMAINS, INTERNSHIP_ROLES } from "./taxonomy.js";
import { COUNTRIES, COUNTRY_CODES } from "./geo.js";
import { isValidTimeZone } from "./time.js";
import { readResume, type Llm } from "./llm.js";
import type { Mailer } from "./mailer.js";
import type { User } from "./store.js";
import { mountRelaunch } from "./routes-relaunch.js";
import { optedOutByBrowser, recordEvent, recordOnce } from "./launch/analytics.js";
import { anonymiseLedger, refundPolicyText } from "./launch/money.js";
import { normaliseMobile } from "./mobile.js";
import { emailKey } from "./telemetry.js";

/** Resume uploads per person per 24 hours. Every attempt counts, including files that fail to read. */
const RESUME_UPLOADS_PER_DAY = 5;
/** Resume errors the person can act on. Anything else reads as an unreadable file. */
const RESUME_ERRORS = ["unsupported_file", "empty_resume", "pdf_too_long", "docx_too_large", "docx_too_complex"];
const REMOTE_PREFS = ["remote", "hybrid", "onsite", "any"];
const LOOKING = ["jobs", "internships", "both"];

export type ProductDeps = {
  cfg: Config; db: Db; billing: Billing; notifier: Notifier; pipeline: Pipeline; llm: Llm | null; emailLogin: boolean; mailer: Mailer;
};
export type Authed = Request & { user: User & { isAdmin: boolean } };
export type Guards = { requireUser: RequestHandler; originGuard: RequestHandler; limiter: RequestHandler };

const strList = (v: unknown, max: number, maxLen = 60): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 0 && s.length <= maxLen))].slice(0, max) : [];

const subView = (s: SubRow | undefined) => s && {
  plan: s.plan, planName: PLANS[s.plan].name, status: s.status, provider: s.provider,
  autoRenews: s.provider === "razorpay_subscription" && !s.cancel_at_period_end,
  cancelAtPeriodEnd: s.cancel_at_period_end, periodStart: s.current_period_start, periodEnd: s.current_period_end,
};

/** Refund wording shown on the plans page. Only the Basic price, never credits, only with the 7-day condition. */
export const refundText = (email: string) =>
  `If in your first 7 days we find no job in your chosen niche and locations scoring 6/10 or more, we refund your Basic plan price of Rs 99 on request. Email ${email || "our support address"} to ask. AI credits are never refunded.`;

export const PROFILE_COLS = `telegram_chat_id is not null as "telegramConnected", telegram_alerts as "telegramAlerts", headline, domain, roles, skills, locations,
  remote_ok as "remoteOk", remote_pref as "remotePref", looking_for as "lookingFor", experience_years::float8 as "experienceYears", field_years::float8 as "fieldYears",
  expected_salary::float8 as "expectedSalary", salary_currency as "salaryCurrency", home_country as "homeCountry", work_countries as "workCountries", needs_sponsorship as "needsSponsorship", timezone, max_alerts_per_day as "maxAlertsPerDay",
  email_digest as "emailDigest", promos_opt_in as "promosOptIn", mobile_number as "mobileNumber", mobile_consent_at as "mobileConsentAt",
  resume_filename as "resumeFilename", resume_uploaded_at as "resumeUploadedAt", (length(resume_text) > 0) as "hasResume",
  alerts_paused as "alertsPaused", got_job_at as "gotJobAt", onboarded_at as "onboardedAt"`;

export function mountProduct(app: Express, deps: ProductDeps, g: Guards) {
  const { cfg, db, billing, notifier, pipeline, llm } = deps;
  const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params))[0];
  const U = (req: Request) => (req as Authed).user;
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_RESUME_BYTES, files: 1 } });
  const requireAdmin: RequestHandler = (req, res, next) => { if (U(req).isAdmin) next(); else res.status(403).json({ error: "forbidden" }); };
  const write = [g.originGuard, g.requireUser];
  const profileLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
  const previewLimiter = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: true, legacyHeaders: false });
  const exportLimiter = rateLimit({ windowMs: 3_600_000, limit: 5, standardHeaders: true, legacyHeaders: false });
  const ensureProfile = (userId: string) => db.query("insert into profiles (user_id) values ($1) on conflict do nothing", [userId]);
  const profileOf = (userId: string) => one(`select ${PROFILE_COLS} from profiles where user_id = $1`, [userId]);

  // ---------- Public ----------
  let statsCache: { at: number; jobs: number; companies: number; sources: number } | undefined;
  app.get("/api/public/config", async (req, res) => {
    if (!statsCache || Date.now() - statsCache.at > 300_000) {
      const s = await one<{ jobs: string; companies: string; sources: string }>(
        "select (select count(*) from jobs where active)::text as jobs, (select count(distinct company) from jobs where active)::text as companies, (select count(*) from sources where enabled)::text as sources");
      statsCache = { at: Date.now(), jobs: Number(s?.jobs ?? 0), companies: Number(s?.companies ?? 0), sources: Number(s?.sources ?? 0) };
    }
    res.json({
      plans: PLAN_ORDER.map((id) => PLANS[id]),
      creditPack: { name: "AI Resume Check and Build Score pack", pricePaise: 49900, credits: 500, validDays: 90, maxBalance: 1500 },
      creditCosts: { resumeCheck: 3, tailor: 4, bestJobs: 4, chatShort: 1, chatLong: 2 },
      trialCredits: { credits: 20, days: 14, plan: "basic" },
      plusMonthCredits: 50,
      refund: { title: "Refund", text: refundText(cfg.supportEmail) },
      // Production mock payments are for the owner only, so the public answer is "off" for everyone else.
      billingMode: cfg.production && cfg.billingMode === "mock" ? "off" : cfg.billingMode,
      googleClientId: cfg.googleClientId,
      emailLogin: deps.emailLogin,
      whatsapp: "coming soon",
      // Manual pay (WhatsApp + UPI) while Razorpay KYC is pending. Hidden on the server for people outside India.
      manualPay: { enabled: cfg.manualPay.enabled, whatsappNumber: cfg.manualPay.whatsappNumber, upiId: cfg.manualPay.upiId, refundPolicy: refundPolicyText, payeeName: cfg.payeeName },
      telegram: { enabled: notifier.telegram.enabled, botUsername: notifier.telegram.botUsername },
      ai: !!llm,
      supportEmail: cfg.supportEmail,
      business: cfg.business,
      domains: DOMAINS, cities: CITIES,
      // Which site answered. The admin site (ADMIN_HOST) shows only the admin screens; the main site shows none.
      site: { adminHostConfigured: !!cfg.adminHost, onAdminHost: !!cfg.adminHost && req.hostname.toLowerCase() === cfg.adminHost },
      countries: COUNTRIES.map((c) => ({ code: c.code, name: c.name, tz: c.tz })),
      internshipRoles: INTERNSHIP_ROLES,
      stats: { jobs: statsCache.jobs, companies: statsCache.companies, sources: statsCache.sources },
    });
  });

  // ---------- Account state ----------
  app.get("/api/account", g.requireUser, async (req, res) => {
    const u = U(req);
    await ensureProfile(u.id);
    const [profile, sub, counts] = await Promise.all([
      profileOf(u.id),
      billing.live(u.id),
      one<{ total: string; today: string; best: number | null }>("select count(*)::text as total, count(*) filter (where created_at > now() - interval '24 hours')::text as today, max(score) as best from matches where user_id = $1 and status = 'new'", [u.id]),
    ]);
    res.json({ user: u, profile, testPayments: mockPaymentsFor(cfg, u.email), subscription: subView(sub) ?? null, matches: { total: Number(counts?.total ?? 0), today: Number(counts?.today ?? 0), best: counts?.best ?? null } });
  });

  /** Settings and the profile page. The intake (/api/intake) writes the same fields one answer at a time. */
  app.put("/api/profile", ...write, profileLimiter, async (req, res) => {
    const u = U(req);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const roles = strList(b.roles, 3), skills = strList(b.skills, 40), locations = strList(b.locations, 15);
    const salary = b.expectedSalary === undefined ? null : Number(b.expectedSalary);
    const years = Number(b.experienceYears);
    const workCountries = strList(b.workCountries, 10, 2).map((c) => c.toUpperCase());
    const homeCountry = typeof b.homeCountry === "string" ? b.homeCountry.toUpperCase() : "";
    const remotePref = typeof b.remotePref === "string" ? b.remotePref : "any";
    const lookingFor = typeof b.lookingFor === "string" ? b.lookingFor : "jobs";
    if (!roles.length) { res.status(400).json({ error: "roles_required" }); return; }
    // The mobile number is checked before anything is saved. Its value is never echoed back in an error.
    const mobileGiven = b.mobileNumber !== undefined;
    const mobile = mobileGiven ? normaliseMobile(b.mobileNumber) : undefined;
    if (mobileGiven && mobile === null) { res.status(400).json({ error: "invalid_mobile" }); return; }
    if (salary !== null && (!Number.isFinite(salary) || salary < 0 || salary > 1_000_000_000)) { res.status(400).json({ error: "invalid_answer" }); return; }
    if (!Number.isFinite(years) || years < 0 || years > 50) { res.status(400).json({ error: "invalid_experience" }); return; }
    if (homeCountry && !COUNTRY_CODES.includes(homeCountry)) { res.status(400).json({ error: "invalid_country" }); return; }
    if (workCountries.some((c) => !COUNTRY_CODES.includes(c))) { res.status(400).json({ error: "invalid_country" }); return; }
    if (typeof b.timezone === "string" && !isValidTimeZone(b.timezone)) { res.status(400).json({ error: "invalid_timezone" }); return; }
    if (!REMOTE_PREFS.includes(remotePref)) { res.status(400).json({ error: "invalid_remote_pref" }); return; }
    if (!LOOKING.includes(lookingFor)) { res.status(400).json({ error: "invalid_looking_for" }); return; }
    await ensureProfile(u.id);
    const current = await one<{ mobile_number: string | null; onboarded: boolean }>("select mobile_number, (onboarded_at is not null) as onboarded from profiles where user_id = $1", [u.id]);
    // Finishing onboarding needs a mobile number, given now or saved earlier.
    if (!current?.onboarded && !(mobile ?? current?.mobile_number)) { res.status(400).json({ error: "mobile_required" }); return; }
    // A new or changed number needs the consent tick. The same number again needs nothing.
    if (mobile && mobile !== current?.mobile_number && b.mobileConsent !== true) { res.status(400).json({ error: "mobile_consent_required" }); return; }
    const countries = [...new Set([...(homeCountry ? [homeCountry] : []), ...workCountries])];
    await db.query(
      `update profiles set headline = $2, domain = $3, roles = $4, skills = $5, locations = $6, remote_ok = $7, remote_pref = $8,
         experience_years = $9, home_country = $10, work_countries = $11, needs_sponsorship = $12, looking_for = $13,
         timezone = coalesce($14, timezone), promos_opt_in = coalesce($15, promos_opt_in),
         onboarded_at = coalesce(onboarded_at, now()), updated_at = now() where user_id = $1`,
      [u.id, String(b.headline ?? "").slice(0, 120), String(b.domain ?? "").slice(0, 60), roles, skills, locations, remotePref !== "onsite", remotePref,
        years, homeCountry, countries, b.needsSponsorship === true, lookingFor,
        typeof b.timezone === "string" ? b.timezone : null, typeof b.promosOptIn === "boolean" ? b.promosOptIn : null]);
    if (typeof b.name === "string" && b.name.trim().length >= 2) await db.query("update users set name = $2 where id = $1", [u.id, b.name.trim().slice(0, 80)]);
    if (b.maxAlertsPerDay !== undefined) await db.query("update profiles set max_alerts_per_day = $2 where user_id = $1", [u.id, clampAlertsPerDay(b.maxAlertsPerDay)]);
    // The consent time is set when the number first arrives or changes; saving the same number keeps the first time.
    if (mobile) await db.query("update profiles set mobile_consent_at = case when mobile_number is distinct from $2 then now() else mobile_consent_at end, mobile_number = $2 where user_id = $1", [u.id, mobile]);
    if (salary !== null) await db.query("update profiles set expected_salary = $2, salary_currency = $3 where user_id = $1", [u.id, salary, salaryCurrency(homeCountry)]);
    // The step-by-step set-up reads its saved answers first, so they must follow what was just saved here.
    await syncAnswers(db, u.id);
    // Onboarding is analytics: skipped when the browser sends Do Not Track or Sec-GPC.
    if (roles.length > 0 && locations.length > 0 && !optedOutByBrowser({ dnt: req.get("dnt"), gpc: req.get("sec-gpc") })) void recordOnce(db, u.id, "onboarding_complete").catch(() => {});
    // A changed profile makes old unsent matches stale: drop them and score again. Saved jobs are kept.
    await db.query("delete from matches where user_id = $1 and notified_at is null and status = 'new' and not saved", [u.id]);
    void pipeline.backfillUser(u.id).catch((e) => console.error("backfill failed:", (e as Error).message));
    res.json({ profile: await profileOf(u.id) });
  });

  /** Resume upload: read in-process (no AI), keep the text and the parse, return what we found with confidence. */
  app.post("/api/profile/resume", ...write, g.limiter, upload.single("file"), async (req, res) => {
    const u = U(req);
    const f = (req as Request & { file?: Express.Multer.File }).file;
    if (!f) { res.status(400).json({ error: "no_file" }); return; }
    await db.query("delete from resume_uploads where user_id = $1::uuid and created_at < now() - interval '2 days'", [u.id]);
    const slot = await db.query(
      "insert into resume_uploads (user_id) select $1::uuid where (select count(*) from resume_uploads where user_id = $1::uuid and created_at > now() - interval '24 hours') < $2 returning id",
      [u.id, RESUME_UPLOADS_PER_DAY]);
    if (!slot.length) { res.status(429).json({ error: "upload_limit", limit: RESUME_UPLOADS_PER_DAY }); return; }
    let text: string;
    try { text = await extractResumeText(f.buffer, f.originalname); }
    catch (e) {
      // Only a successful read counts toward the daily allowance: give the slot back.
      await db.query("delete from resume_uploads where id = $1", [slot[0].id]);
      const msg = (e as Error).message;
      if (msg === "extract_timeout") { res.status(503).json({ error: "extract_timeout" }); return; }
      res.status(400).json({ error: RESUME_ERRORS.includes(msg) ? msg : "unreadable_file" });
      return;
    }
    const parse = parseResume(text);
    // With the AI on, a short Haiku read suggests the person's real roles (not only the ones written in the resume).
    // It costs no credits, goes through the same limits and spend ceiling as every AI call, and never blocks the upload.
    if (llm) {
      const read = await runAi(db, cfg, u.id, "resume_read", 0, AI_CAPS.resume_read,
        async () => readResume(llm, text)).catch(() => null);
      if (read?.ok) mergeAiRead(parse, read.value);
    }
    await ensureProfile(u.id);
    await db.query("update profiles set resume_text = $2, resume_filename = $3, resume_uploaded_at = now(), resume_parse = $4::jsonb, updated_at = now() where user_id = $1",
      [u.id, text, f.originalname.slice(0, 120), JSON.stringify(parse)]);
    const guess = {
      headline: parse.headline?.value ?? "",
      roles: parse.titles.map((t) => t.value).slice(0, 6),
      skills: parse.skills.map((s) => s.value).slice(0, 25),
      locations: parse.locations.map((l) => l.value).slice(0, 3),
      countries: parse.countries.map((c) => c.value),
      experienceYears: parse.totalYears?.value ?? null,
      fieldYears: parse.fieldYears?.value ?? null,
    };
    res.json({ guess, parse, chars: text.length });
  });

  app.delete("/api/profile/resume", ...write, async (req, res) => {
    await db.query("update profiles set resume_text = '', resume_filename = null, resume_uploaded_at = null, resume_parse = null where user_id = $1", [U(req).id]);
    await db.query("delete from tailored_resumes where user_id = $1", [U(req).id]);
    await db.query("delete from resume_checks where user_id = $1", [U(req).id]);
    res.status(204).end();
  });

  /** Settings switches and the daily limit. The limit is clamped to 1..10 on the server. */
  app.patch("/api/account/alerts", ...write, async (req, res) => {
    const b = (req.body ?? {}) as { paused?: unknown; emailDigest?: unknown; telegramAlerts?: unknown; maxAlertsPerDay?: unknown; promosOptIn?: unknown };
    const u = U(req);
    await ensureProfile(u.id);
    if (typeof b.paused === "boolean") await db.query("update profiles set alerts_paused = $2 where user_id = $1", [u.id, b.paused]);
    if (typeof b.emailDigest === "boolean") await db.query("update profiles set email_digest = $2 where user_id = $1", [u.id, b.emailDigest]);
    if (typeof b.telegramAlerts === "boolean") await db.query("update profiles set telegram_alerts = $2 where user_id = $1", [u.id, b.telegramAlerts]);
    if (typeof b.promosOptIn === "boolean") await db.query("update profiles set promos_opt_in = $2 where user_id = $1", [u.id, b.promosOptIn]);
    if (b.maxAlertsPerDay !== undefined) await db.query("update profiles set max_alerts_per_day = $2 where user_id = $1", [u.id, clampAlertsPerDay(b.maxAlertsPerDay)]);
    res.json({ profile: await profileOf(u.id) });
  });

  /** "I got a job": stops renewal and alerts. Nothing is refunded and nothing more is charged. */
  app.post("/api/account/got-job", ...write, async (req, res) => {
    const u = U(req);
    await ensureProfile(u.id);
    await db.query("update profiles set got_job_at = now(), alerts_paused = true where user_id = $1", [u.id]);
    let sub: SubRow | null | undefined;
    try { sub = await billing.cancel(u.id, "got_job"); }
    catch (e) { console.error("cancel on got-job failed:", (e as Error).message); res.status(502).json({ error: "cancel_failed" }); return; }
    res.json({ subscription: subView(sub ?? undefined) ?? null });
  });
  app.post("/api/account/looking-again", ...write, async (req, res) => {
    await db.query("update profiles set got_job_at = null, alerts_paused = false where user_id = $1", [U(req).id]);
    res.status(204).end();
  });

  /**
   * The mobile number on its own, from the onboarding summary (Profile saves it with the rest). Consent is needed
   * for a new or changed number. If the questions are already answered, this finishes onboarding.
   */
  app.put("/api/account/mobile", ...write, profileLimiter, async (req, res) => {
    const u = U(req);
    const b = (req.body ?? {}) as { mobileNumber?: unknown; mobileConsent?: unknown };
    const mobile = normaliseMobile(b.mobileNumber);
    if (!mobile) { res.status(400).json({ error: "invalid_mobile" }); return; }
    await ensureProfile(u.id);
    const current = await one<{ mobile_number: string | null }>("select mobile_number from profiles where user_id = $1", [u.id]);
    if (mobile !== current?.mobile_number && b.mobileConsent !== true) { res.status(400).json({ error: "mobile_consent_required" }); return; }
    await db.query("update profiles set mobile_consent_at = case when mobile_number is distinct from $2 then now() else mobile_consent_at end, mobile_number = $2, updated_at = now() where user_id = $1", [u.id, mobile]);
    if (isComplete(await loadContext(db, u.id))) await db.query("update profiles set onboarded_at = coalesce(onboarded_at, now()) where user_id = $1", [u.id]);
    res.json({ profile: await profileOf(u.id) });
  });

  /** Telegram: a one-time link (30 minutes). The user opens it, presses Start, and the webhook stores their chat. */
  app.post("/api/account/telegram/link", ...write, g.limiter, async (req, res) => {
    if (!notifier.telegram.enabled) { res.status(503).json({ error: "telegram_disabled" }); return; }
    await ensureProfile(U(req).id);
    res.json(await notifier.telegram.createLink(U(req).id));
  });
  app.post("/api/account/telegram/disconnect", ...write, async (req, res) => {
    await ensureProfile(U(req).id);
    await notifier.telegram.disconnect(U(req).id);
    res.json({ profile: await profileOf(U(req).id) });
  });

  /** Everything we hold about the signed-in person, as one JSON file (data portability). */
  app.get("/api/account/export", g.requireUser, exportLimiter, async (req, res) => {
    const u = U(req);
    const [account, profile, matches, payments, notifications, tailored, credits, signins, activeDays, telemetry, aiUsage] = await Promise.all([
      one(`select email, name, picture, created_at as "createdAt", terms_version as "termsVersion", terms_accepted_at as "termsAcceptedAt" from users where id = $1`, [u.id]),
      // select * includes mobile_number and mobile_consent_at, so the export carries the mobile number and its consent time.
      one("select * from profiles where user_id = $1", [u.id]),
      db.query(`select m.score, m.reasons, m.why, m.status, m.feedback, m.created_at as "createdAt", j.title, j.company, j.location, j.url
        from matches m join jobs j on j.id = m.job_id where m.user_id = $1 order by m.created_at desc`, [u.id]),
      db.query(`select provider_payment_id as "paymentId", amount_paise as "amountPaise", status, created_at as "createdAt" from payments where user_id = $1 order by created_at desc`, [u.id]),
      db.query(`select channel, kind, status, error, job_count as "jobCount", created_at as "createdAt" from notifications where user_id = $1 order by created_at desc`, [u.id]),
      db.query(`select j.title, j.company, t.content, t.created_at as "createdAt", t.delivered_at as "deliveredAt"
        from tailored_resumes t join matches m on m.id = t.match_id join jobs j on j.id = m.job_id where t.user_id = $1 order by t.created_at desc`, [u.id]),
      db.query(`select source, amount, used, granted_at as "grantedAt", expires_at as "expiresAt" from credit_grants where user_id = $1 order by granted_at desc`, [u.id]),
      // Security log: this person's own sign-ins (their address included, since it is their data).
      db.query(`select created_at as "createdAt", outcome, method, reason, ip, browser, os from signin_log where user_id = $1 order by created_at desc`, [u.id]),
      db.query(`select to_char(day, 'YYYY-MM-DD') as day from user_activity_days where user_id = $1 order by day desc`, [u.id]),
      db.query(`select created_at as "createdAt", name, el, route from telemetry_events where user_id = $1 order by created_at desc limit 5000`, [u.id]),
      db.query(`select to_char(day, 'YYYY-MM-DD') as day, feature, calls, tokens_in as "tokensIn", tokens_out as "tokensOut", cost_paise as "costPaise"
        from telemetry_ai_daily where user_id = $1
        union all select to_char((created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD'), feature, 1, tokens_in, tokens_out, est_cost_paise
        from ai_ledger where user_id = $1 and status = 'committed' order by 1 desc`, [u.id]),
    ]);
    if (profile) delete (profile as Record<string, unknown>).user_id;
    res.setHeader("Content-Disposition", "attachment; filename=\"hirely-my-data.json\"");
    res.json({ exportedAt: new Date().toISOString(), account, profile: profile ?? null, matches, payments, notifications, tailoredResumes: tailored, aiCredits: credits,
      signIns: signins, activeDays, usageEvents: telemetry, aiUsage });
  });

  /** Erases a person and everything stored about them (DPDP: right to erasure). Used by the person and by the admin. */
  const eraseUser = async (u: { id: string; email: string }, reason: string) => {
    await billing.cancel(u.id, reason);
    // Payment ledger rows are kept for 8 years (books of account) but lose the person's id and email.
    // One transaction: if the final delete fails, nothing is anonymised and the account is intact.
    await db.transaction(async (tx) => {
      await anonymiseLedger(tx, u.id);
      await tx.query("update launch_codes set redeemed_by = null where redeemed_by = $1", [u.id]);
      // Failed sign-ins for this email before or without an account are matched by the keyed hash of the address.
      await tx.query("delete from signin_log where email_key = $1", [emailKey(cfg.jwtSecret, u.email)]);
      await tx.query("delete from users where id = $1", [u.id]); // cascades to profile, matches, payments, notifications, credits, chat, events, feedback
    });
  };

  /** Deletes the account and everything stored about the person (DPDP: right to erasure). */
  app.delete("/api/account", ...write, async (req, res) => {
    const u = U(req);
    try { await eraseUser(u, "account_deleted"); } catch (e) { console.error("account delete failed:", (e as Error).message); res.status(502).json({ error: "cancel_failed" }); return; }
    res.clearCookie("hirely_session", { path: "/" });
    res.status(204).end();
  });

  // ---------- Matches ----------
  const MATCH_SELECT = `select m.id, m.score, m.reasons, nullif(m.why, '') as why, m.status, m.feedback, m.saved, m.created_at as "createdAt",
      j.title, j.company, j.location, j.remote, j.url, j.salary, j.posted_at as "postedAt", j.active,
      j.job_type as "jobType", j.location_scope as "scope", j.countries,
      exists (select 1 from tailored_resumes t where t.match_id = m.id) as tailored
    from matches m join jobs j on j.id = m.job_id`;

  /** The person's home dashboard: only real counts from their own matches. */
  app.get("/api/dashboard", g.requireUser, async (req, res) => {
    const u = U(req);
    const [counts, week, top] = await Promise.all([
      one<Record<string, number>>(`select
          count(*) filter (where status = 'new')::int as "new",
          count(*) filter (where status = 'new' and created_at > now() - interval '24 hours')::int as today,
          count(*) filter (where status = 'new' and score >= 8)::int as strong,
          count(*) filter (where saved)::int as saved,
          count(*) filter (where status = 'applied')::int as applied
        from matches where user_id = $1`, [u.id]),
      db.query<{ day: string; count: number }>(`select to_char(d.day, 'YYYY-MM-DD') as day, count(m.id)::int as count
        from generate_series(current_date - 6, current_date, interval '1 day') as d(day)
        left join matches m on m.user_id = $1 and m.created_at >= d.day and m.created_at < d.day + interval '1 day'
        group by d.day order by d.day`, [u.id]),
      db.query(`select m.id, m.score, j.title, j.company, j.location from matches m join jobs j on j.id = m.job_id
        where m.user_id = $1 and m.status = 'new' order by m.score desc, m.created_at desc limit 6`, [u.id]),
    ]);
    res.json({ counts, week, top });
  });

  app.get("/api/matches", g.requireUser, async (req, res) => {
    const u = U(req);
    const saved = req.query.status === "saved";
    const status = ["new", "applied", "dismissed"].includes(String(req.query.status)) ? String(req.query.status) : "new";
    const rows = await db.query(`${MATCH_SELECT} where m.user_id = $1 and ${saved ? "m.saved and $2::text = 'saved'" : "m.status = $2"} order by date_trunc('day', m.created_at) desc, m.score desc, m.created_at desc limit 100`, [u.id, saved ? "saved" : status]);
    res.json({ matches: rows, subscribed: !!(await billing.live(u.id)) });
  });

  /**
   * Before a niche is saved: how many current open jobs fit this profile, per role, with a few examples. Nothing is saved.
   * covered: at least one open job fits. When not covered, POST /api/niche-requests records the request.
   */
  app.get("/api/matches/preview", g.requireUser, previewLimiter, async (req, res) => {
    const row = await one<ProfileRow & { onboarded: boolean }>(
      `select roles, skills, locations, remote_ok, experience_years::float8 as experience_years, home_country, work_countries, needs_sponsorship, looking_for,
         (onboarded_at is not null) as onboarded from profiles where user_id = $1`, [U(req).id]);
    if (!row || !row.onboarded) { res.json({ count: 0, strong: 0, examples: [], covered: false, roles: [] }); return; }
    const base = profileFromRow(row);
    const found = await pipeline.backfillUser(U(req).id, { save: false, profile: base });
    const roles = [];
    for (const r of base.roles.slice(0, 3)) {
      const n = await pipeline.backfillUser(U(req).id, { save: false, profile: { ...base, roles: [r] } });
      roles.push({ role: r, count: n.length });
    }
    res.json({
      count: found.length, strong: found.filter((f) => f.score >= 7).length, covered: found.length > 0,
      roles,
      examples: found.slice(0, 4).map((f) => ({ title: f.title, company: f.company, location: f.location, score: f.score, reasons: f.reasons })),
    });
  });

  app.patch("/api/matches/:id", ...write, async (req, res) => {
    const b = (req.body ?? {}) as { status?: unknown; feedback?: unknown; saved?: unknown };
    const saved = typeof b.saved === "boolean" ? b.saved : null;
    const status = ["new", "applied", "dismissed"].includes(String(b.status)) ? String(b.status) : null;
    const feedback = ["good", "bad"].includes(String(b.feedback)) ? String(b.feedback) : null;
    const row = await one("update matches set status = coalesce($3, status), feedback = coalesce($4, feedback), saved = coalesce($5::boolean, saved) where id = $1 and user_id = $2 returning id", [req.params.id, U(req).id, status, feedback, saved]);
    if (!row) { res.status(404).json({ error: "not_found" }); return; }
    // Product events (job data), counted per person. Respects the Settings switch.
    if (status === "applied") void recordEvent(db, U(req).id, "job_applied").catch(() => {});
    if (status === "dismissed") void recordEvent(db, U(req).id, "job_not_for_me").catch(() => {});
    if (saved === true) void recordEvent(db, U(req).id, "job_saved").catch(() => {});
    res.json({ ok: true });
  });

  app.get("/api/matches/:id/tailor", g.requireUser, async (req, res) => {
    const row = await one<{ content: string; created_at: Date; title: string; company: string; url: string; unverified: string[] }>(
      `select t.content, t.created_at, t.unverified, j.title, j.company, j.url from tailored_resumes t join matches m on m.id = t.match_id join jobs j on j.id = m.job_id where t.match_id = $1 and t.user_id = $2`, [req.params.id, U(req).id]);
    if (!row) { res.status(404).json({ error: "not_found" }); return; }
    res.json({ content: row.content, createdAt: row.created_at, title: row.title, company: row.company, url: row.url, unverified: row.unverified ?? [] });
  });

  /** The tailored resume as a Word file. Only the owner of the match can download it. */
  app.get("/api/matches/:id/tailor.docx", g.requireUser, async (req, res) => {
    const matchId = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(matchId)) { res.status(404).json({ error: "not_found" }); return; }
    const row = await one<{ content: string; title: string; company: string }>(
      "select t.content, j.title, j.company from tailored_resumes t join matches m on m.id = t.match_id join jobs j on j.id = m.job_id where t.match_id = $1 and t.user_id = $2",
      [matchId, U(req).id]);
    if (!row) { res.status(404).json({ error: "not_found" }); return; }
    const file = await buildResumeDocx(row.content);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="${resumeFileName(row.company, row.title)}"`);
    res.send(file);
  });

  // ---------- Billing ----------
  app.get("/api/billing", g.requireUser, async (req, res) => {
    const u = U(req);
    const [sub, history, payments] = await Promise.all([billing.live(u.id), billing.history(u.id), billing.payments(u.id)]);
    const mode = mockPaymentsFor(cfg, u.email) ? "mock" : cfg.production && cfg.billingMode === "mock" ? "off" : cfg.billingMode;
    res.json({
      mode, subscription: subView(sub) ?? null,
      history: history.map((h) => subView(h)),
      payments: payments.map((p) => ({ id: p.provider_payment_id, amountPaise: p.amount_paise, status: p.status, at: p.created_at })),
    });
  });

  app.post("/api/billing/checkout", ...write, g.limiter, async (req, res) => {
    const plan = (req.body as { plan?: unknown })?.plan;
    if (!isPlanId(plan)) { res.status(400).json({ error: "invalid_plan" }); return; }
    try {
      res.json({ ...(await billing.startCheckout(U(req), plan)), prefill: { name: U(req).name, email: U(req).email } });
    } catch (e) {
      const msg = (e as Error).message;
      if (["billing_off", "already_subscribed", "downgrade_at_period_end"].includes(msg)) { res.status(409).json({ error: msg }); return; }
      console.error("checkout failed:", msg);
      res.status(502).json({ error: "payment_provider_error" });
    }
  });

  app.post("/api/billing/confirm", ...write, async (req, res) => {
    try {
      const sub = await billing.confirmCheckout(U(req).id, (req.body ?? {}) as Record<string, string>);
      if (!sub) { res.status(404).json({ error: "not_found" }); return; }
      void pipeline.backfillUser(U(req).id).catch((e) => console.error("backfill failed:", (e as Error).message));
      void notifier.welcome(U(req).id).catch(() => {});
      res.json({ subscription: subView(sub) });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg === "billing_off") { res.status(409).json({ error: msg }); return; }
      res.status(msg === "not_found" ? 404 : 400).json({ error: ["bad_signature", "bad_request", "not_found"].includes(msg) ? msg : "confirm_failed" });
    }
  });

  app.post("/api/billing/cancel", ...write, async (req, res) => {
    try {
      const sub = await billing.cancel(U(req).id, String((req.body as { reason?: unknown })?.reason ?? "user"));
      res.json({ subscription: subView(sub ?? undefined) ?? null });
    } catch (e) { console.error("cancel failed:", (e as Error).message); res.status(502).json({ error: "cancel_failed" }); }
  });

  // ---------- Webhooks (raw body: signatures are computed over the exact bytes) ----------
  app.post("/api/webhooks/razorpay", async (req, res) => {
    const ok = Buffer.isBuffer(req.body) && (await billing.handleWebhook(req.body, req.get("x-razorpay-signature") ?? "", req.get("x-razorpay-event-id") ?? ""));
    res.status(ok ? 200 : 400).json({ ok });
  });
  // Telegram checks this secret header itself; the handler compares it in constant time and answers 200 when done.
  app.post("/api/webhooks/telegram", async (req, res) => {
    const status = await notifier.telegram.handleWebhook(req.get("x-telegram-bot-api-secret-token"), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    res.status(status).end();
  });

  // ---------- Admin ----------
  app.get("/api/admin/overview", g.requireUser, requireAdmin, async (_req, res) => {
    const n = async (sql: string) => Number((await one<{ n: string }>(sql))?.n ?? 0);
    const [users, onboarded, active, revenue, jobs, jobs24, matches24, sent24, failed24, byPlan, badSources, niche, aiSpend] = await Promise.all([
      n("select count(*)::text as n from users"),
      n("select count(*)::text as n from profiles where onboarded_at is not null"),
      n("select count(distinct user_id)::text as n from subscriptions where status = 'active' and current_period_end > now()"),
      n("select coalesce(sum(amount_paise),0)::text as n from payments where status = 'captured' and created_at > date_trunc('month', now())"),
      n("select count(*)::text as n from jobs where active"),
      n("select count(*)::text as n from jobs where first_seen_at > now() - interval '24 hours'"),
      n("select count(*)::text as n from matches where created_at > now() - interval '24 hours'"),
      n("select count(*)::text as n from notifications where status = 'sent' and created_at > now() - interval '24 hours'"),
      n("select count(*)::text as n from notifications where status = 'failed' and created_at > now() - interval '24 hours'"),
      db.query("select plan, count(distinct user_id)::int as users from subscriptions where status = 'active' and current_period_end > now() group by plan"),
      db.query("select kind, token, company, fail_count as \"failCount\", last_error as \"lastError\", enabled from sources where fail_count > 0 order by fail_count desc limit 15"),
      n("select count(*)::text as n from niche_requests where status = 'open'"),
      n("select coalesce(spent_paise, 0)::text as n from ai_budget where month = to_char(now() at time zone 'UTC', 'YYYY-MM')"),
    ]);
    res.json({ users, onboarded, activeSubscribers: active, revenueThisMonthPaise: revenue, jobs, jobs24, matches24, sent24, failed24, byPlan, badSources,
      openNicheRequests: niche, aiSpendThisMonthPaise: aiSpend,
      config: { billingMode: cfg.billingMode, ai: !!llm, google: !!cfg.googleClientId, emailLogin: deps.emailLogin, supportEmail: cfg.supportEmail, telegram: !!cfg.telegram } });
  });

  app.get("/api/admin/sources", g.requireUser, requireAdmin, async (_req, res) => {
    res.json({ kinds: SOURCE_KINDS, sources: await db.query(
      `select s.id, s.kind, s.token, s.company, s.enabled, s.interval_min as "intervalMin", s.last_ok_at as "lastOkAt", s.fail_count as "failCount", s.last_error as "lastError", s.last_count as "lastCount",
         (select count(*)::int from jobs j where j.source_id = s.id and j.active) as jobs from sources s order by s.enabled desc, jobs desc, s.company limit 600`) });
  });
  app.post("/api/admin/sources", ...write, requireAdmin, async (req, res) => {
    const b = (req.body ?? {}) as { kind?: unknown; token?: unknown; company?: unknown };
    const token = String(b.token ?? "").trim();
    if (!SOURCE_KINDS.includes(String(b.kind)) || !/^[\w .&+-]{1,80}$/.test(token)) { res.status(400).json({ error: "bad_request" }); return; }
    const row = await one("insert into sources (kind, token, company) values ($1,$2,$3) on conflict (kind, token) do update set enabled = true, fail_count = 0 returning id", [b.kind, token, String(b.company ?? token).trim().slice(0, 120)]);
    res.json(row);
  });
  app.patch("/api/admin/sources/:id", ...write, requireAdmin, async (req, res) => {
    const enabled = (req.body as { enabled?: unknown })?.enabled === true;
    await db.query("update sources set enabled = $2, fail_count = 0, last_error = null where id = $1", [req.params.id, enabled]);
    res.json({ ok: true });
  });
  app.get("/api/admin/users", g.requireUser, requireAdmin, async (_req, res) => {
    res.json({ users: await db.query(
      `select u.id, u.name, u.email, u.created_at as "createdAt", p.roles, p.got_job_at as "gotJobAt", p.home_country as "homeCountry", p.looking_for as "lookingFor",
         p.mobile_number as "mobileNumber", p.mobile_consent_at as "mobileConsentAt", p.max_alerts_per_day as "maxAlertsPerDay", p.alerts_paused as "alertsPaused", p.onboarded_at as "onboardedAt",
         (select plan from subscriptions s where s.user_id = u.id and s.status = 'active' and s.current_period_end > now() order by current_period_end desc limit 1) as plan,
         (select count(*)::int from matches m where m.user_id = u.id) as matches
       from users u left join profiles p on p.user_id = u.id order by u.created_at desc limit 300`) });
  });

  /** Admin: pause or resume one person's alerts (they keep their account and plan). */
  app.patch("/api/admin/users/:id/alerts", ...write, requireAdmin, async (req, res) => {
    const id = String(req.params.id);
    const paused = req.body?.paused;
    if (typeof paused !== "boolean" || !/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: "bad_request" }); return; }
    const done = await db.query("update profiles set alerts_paused = $2 where user_id = $1 returning user_id", [id, paused]);
    if (!done.length) { res.status(404).json({ error: "not_found" }); return; }
    await db.query("insert into admin_audit (admin_email, action, target, after_state) values ($1, $2, $3, $4::jsonb)", [U(req).email, paused ? "user_alerts_paused" : "user_alerts_resumed", id, JSON.stringify({ paused })]);
    res.json({ ok: true, paused });
  });

  /**
   * Admin: delete a person and everything stored about them. The admin must type the person's email, an admin account
   * can never be deleted here, and the audit log keeps only the id (no name or email) so the erasure is real.
   */
  app.delete("/api/admin/users/:id", ...write, requireAdmin, async (req, res) => {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: "bad_request" }); return; }
    const target = (await db.query<{ id: string; email: string }>("select id, email from users where id = $1", [id]))[0];
    if (!target) { res.status(404).json({ error: "not_found" }); return; }
    if (cfg.adminEmails.includes(target.email.toLowerCase())) { res.status(403).json({ error: "cannot_delete_admin" }); return; }
    if (String(req.body?.confirmEmail ?? "").trim().toLowerCase() !== target.email.toLowerCase()) { res.status(400).json({ error: "confirm_email_mismatch" }); return; }
    const plan = (await db.query<{ plan: string }>("select plan from subscriptions where user_id = $1 and status = 'active' and current_period_end > now() limit 1", [target.id]))[0]?.plan ?? null;
    try { await eraseUser(target, "deleted_by_admin"); } catch (e) { console.error("admin delete failed:", (e as Error).message); res.status(502).json({ error: "cancel_failed" }); return; }
    await db.query("insert into admin_audit (admin_email, action, target, after_state) values ($1, 'user_deleted', $2, $3::jsonb)", [U(req).email, target.id, JSON.stringify({ hadPlan: plan })]);
    res.json({ ok: true });
  });

  mountRelaunch(app, deps, g, { write, requireAdmin, one, U });

  // Upload errors (file too large, etc.) arrive here.
  app.use((err: Error & { code?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.code === "LIMIT_FILE_SIZE") { res.status(413).json({ error: "file_too_large" }); return; }
    next(err);
  });
}

export { STORE_MIN_SCORE };
