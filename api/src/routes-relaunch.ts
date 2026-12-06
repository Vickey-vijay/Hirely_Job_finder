import type { Express, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import type { ProductDeps, Guards } from "./routes.js";
import type { User } from "./store.js";
import { saveAnswer, intakeView, intakeSummary } from "./intake/service.js";
import { balance, summary as creditSummary } from "./credits.js";
import { runAi, type AiError } from "./ai-run.js";
import { chatHistory, chatTurn } from "./chat.js";
import { fitTokens, unverifiedFacts } from "./ai-guard.js";
import { profileFromRow, type ProfileRow } from "./pipeline.js";
import { resumeCheck, pickBest, tailor } from "./llm.js";
import { AI_CAPS, CREDIT_COST } from "./plans.js";
import { COUNTRY_CODES, countryName } from "./geo.js";

/**
 * The relaunch endpoints: intake, niche requests, AI credits, the AI features, and their admin views.
 * Every AI route checks, in order: AI configured, an active plan, then the feature (see ai-run.ts for the rest).
 */

export type RelaunchCtx = {
  write: RequestHandler[];
  requireAdmin: RequestHandler;
  one: <T>(sql: string, params?: unknown[]) => Promise<T | undefined>;
  U: (req: Request) => User & { isAdmin: boolean };
};

const AI_ERRORS: Record<AiError, [number, string]> = {
  rate_limited: [429, "rate_limited"],
  ai_paused: [503, "ai_paused"],
  insufficient_credits: [402, "insufficient_credits"],
  ai_failed: [502, "ai_failed"],
};

const CREDIT_MESSAGE = "We are working to add {niche} for these countries within 24 hours. We will email you when it is added.";

export function mountRelaunch(app: Express, deps: ProductDeps, g: Guards, c: RelaunchCtx) {
  const { cfg, db, billing, pipeline, llm, mailer } = deps;
  const { write, requireAdmin, one, U } = c;
  const intakeLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
  const aiLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

  // ---------- Intake (no AI) ----------
  app.get("/api/intake", g.requireUser, async (req, res) => {
    res.json(await intakeView(db, U(req).id));
  });

  /** The next question only, with progress. Pre-filled values and "We found X. Right?" are in the question. */
  app.get("/api/intake/next", g.requireUser, async (req, res) => {
    const v = await intakeView(db, U(req).id);
    res.json({ next: v.next, complete: v.complete, progress: v.progress });
  });

  /** Saves one answer (new or an edit of an earlier one), writes it to the profile, returns the next question. */
  app.post("/api/intake/answer", ...write, intakeLimiter, async (req, res) => {
    const b = (req.body ?? {}) as { key?: unknown; value?: unknown };
    const r = await saveAnswer(db, U(req).id, b.key, b.value);
    if (!r.ok) { res.status(400).json({ error: r.error }); return; }
    if (r.complete) void pipeline.backfillUser(U(req).id).catch((e) => console.error("backfill failed:", (e as Error).message));
    res.json(r);
  });

  app.get("/api/intake/summary", g.requireUser, async (req, res) => {
    res.json(await intakeSummary(db, U(req).id));
  });

  // ---------- Niche requests ----------
  /**
   * A niche (role) and countries we do not cover yet. Nothing blocks the person: one row per niche (no duplicates),
   * and support is emailed when the niche has no open matches. The reply promises 24 hours only in that case.
   */
  app.post("/api/niche-requests", ...write, g.limiter, async (req, res) => {
    const id = U(req).id;
    const b = (req.body ?? {}) as { niche?: unknown; countries?: unknown };
    const niche = typeof b.niche === "string" ? b.niche.replace(/\s+/g, " ").trim().toLowerCase() : "";
    if (niche.length < 2 || niche.length > 80) { res.status(400).json({ error: "invalid_niche" }); return; }
    const given = Array.isArray(b.countries) ? b.countries.filter((x): x is string => typeof x === "string").map((x) => x.toUpperCase()) : [];
    const profile = await one<ProfileRow & { onboarded: boolean }>(
      `select roles, skills, locations, remote_ok, experience_years::float8 as experience_years, home_country, work_countries, needs_sponsorship, looking_for,
         (onboarded_at is not null) as onboarded from profiles where user_id = $1`, [id]);
    const countries = (given.length ? given : profile?.work_countries ?? []).filter((x) => COUNTRY_CODES.includes(x));
    if (!countries.length) { res.status(400).json({ error: "invalid_country" }); return; }

    const existing = await one<{ id: string; status: string; covered: boolean }>("select id, status, covered from niche_requests where user_id = $1 and niche = $2", [id, niche]);
    if (existing) {
      const willAdd = existing.status === "open" && !existing.covered;
      res.json({ id: existing.id, status: existing.status, covered: existing.covered, duplicate: true, willAddWithin24h: willAdd,
        message: willAdd ? CREDIT_MESSAGE.replace("{niche}", niche) : "This niche is already on your list." });
      return;
    }
    const base = profile ? profileFromRow(profile) : { roles: [], skills: [], locations: [], remoteOk: true, experienceYears: 0, workCountries: [], lookingFor: "jobs" as const };
    const found = await pipeline.backfillUser(id, { save: false, profile: { ...base, roles: [niche], workCountries: countries } });
    const covered = found.length > 0;
    const row = await one<{ id: string }>(
      "insert into niche_requests (user_id, niche, countries, covered) values ($1, $2, $3, $4) on conflict (user_id, niche) do nothing returning id",
      [id, niche, countries, covered]);
    if (!row) { res.status(409).json({ error: "already_requested" }); return; }

    let emailed = false;
    if (!covered && cfg.supportEmail && mailer.enabled) {
      try {
        const who = await one<{ name: string; email: string }>("select name, email from users where id = $1", [id]);
        await mailer.send(cfg.supportEmail, `Niche request: ${niche} (${countries.join(", ")})`,
          `A person asked for a niche we do not cover yet.\n\nNiche: ${niche}\nCountries: ${countries.map((x) => `${countryName(x)} (${x})`).join(", ")}\nName: ${who?.name ?? ""}\nEmail: ${who?.email ?? ""}\nRequest id: ${row.id}\n\nAdd it in the admin page, then mark it added so the person is emailed.`);
        await db.query("update niche_requests set email_sent = true where id = $1", [row.id]);
        emailed = true;
      } catch (e) { console.error("niche request email failed:", (e as Error).message); }
    }
    res.status(201).json({
      id: row.id, status: "open", covered, duplicate: false, emailed,
      willAddWithin24h: !covered,
      message: covered ? "You can already see matches for this niche." : CREDIT_MESSAGE.replace("{niche}", niche),
    });
  });

  app.get("/api/niche-requests", g.requireUser, async (req, res) => {
    res.json({ requests: await db.query(
      `select id, niche, countries, covered, status, created_at as "createdAt", added_at as "addedAt" from niche_requests where user_id = $1 order by created_at desc limit 50`, [U(req).id]) });
  });

  // ---------- Credits ----------
  app.get("/api/credits", g.requireUser, async (req, res) => {
    res.json(await creditSummary(db, U(req).id));
  });

  app.post("/api/credits/pack/checkout", ...write, g.limiter, async (req, res) => {
    try {
      res.json(await billing.startPackCheckout(U(req)));
    } catch (e) {
      const msg = (e as Error).message;
      if (["billing_off", "plan_required", "pack_cap"].includes(msg)) { res.status(msg === "plan_required" ? 402 : 409).json({ error: msg }); return; }
      console.error("pack checkout failed:", msg);
      res.status(502).json({ error: "payment_provider_error" });
    }
  });

  app.post("/api/credits/pack/confirm", ...write, async (req, res) => {
    try {
      await billing.confirmPackCheckout(U(req).id, (req.body ?? {}) as Record<string, string>);
      res.json(await creditSummary(db, U(req).id));
    } catch (e) {
      const msg = (e as Error).message;
      const code = msg === "not_found" ? 404 : msg === "billing_off" ? 409 : 400;
      res.status(code).json({ error: ["bad_signature", "bad_request", "not_found", "billing_off"].includes(msg) ? msg : "confirm_failed" });
    }
  });

  // ---------- AI gates ----------
  /** AI configured, and an active plan. Returns false after answering. */
  const aiGate = async (req: Request, res: Response): Promise<boolean> => {
    if (!llm) { res.status(503).json({ error: "ai_not_configured" }); return false; }
    if (!(await billing.live(U(req).id))) { res.status(402).json({ error: "plan_required" }); return false; }
    return true;
  };
  const sendAiError = (res: Response, e: AiError) => {
    const [status, code] = AI_ERRORS[e];
    res.status(status).json({ error: code });
  };

  // ---------- Resume check and Build Score ----------
  app.get("/api/ai/resume-check", g.requireUser, async (req, res) => {
    const row = await one<{ result: unknown; created_at: Date }>("select result, created_at from resume_checks where user_id = $1 order by created_at desc limit 1", [U(req).id]);
    res.json({ check: row ? { result: row.result, createdAt: row.created_at } : null, creditCost: CREDIT_COST.resume_check });
  });

  app.post("/api/ai/resume-check", ...write, aiLimiter, async (req, res) => {
    if (!(await aiGate(req, res))) return;
    const id = U(req).id;
    const b = (req.body ?? {}) as { targetRole?: unknown };
    const target = typeof b.targetRole === "string" && b.targetRole.trim() ? b.targetRole.replace(/\s+/g, " ").trim().slice(0, 80) : null;
    const p = await one<{ resume_text: string }>("select resume_text from profiles where user_id = $1", [id]);
    if (!p || p.resume_text.length < 80) { res.status(400).json({ error: "resume_required" }); return; }
    const out = await runAi(db, cfg, id, "resume_check", CREDIT_COST.resume_check, AI_CAPS.resume_check, async () => {
      const r = await resumeCheck(llm!, { resume: fitTokens(p.resume_text, 5500), targetRole: target });
      return { value: r.value, tokensIn: r.tokensIn, tokensOut: r.tokensOut };
    });
    if (!out.ok) { sendAiError(res, out.error); return; }
    await db.query("insert into resume_checks (user_id, result) values ($1, $2::jsonb)", [id, JSON.stringify(out.value)]);
    res.json({ result: out.value, charged: out.charged, creditCost: CREDIT_COST.resume_check });
  });

  // ---------- Best jobs picker (only the person's own stored matches) ----------
  app.post("/api/ai/best-jobs", ...write, aiLimiter, async (req, res) => {
    if (!(await aiGate(req, res))) return;
    const id = U(req).id;
    const rows = await db.query<{ id: string; title: string; company: string; location: string; score: number; reasons: string[] }>(
      `select m.id, j.title, j.company, j.location, m.score, m.reasons from matches m join jobs j on j.id = m.job_id
       where m.user_id = $1 and m.status = 'new' and j.active and j.location_scope <> 'unknown' order by m.score desc, m.created_at desc limit 25`, [id]);
    if (!rows.length) { res.status(400).json({ error: "no_matches" }); return; }
    const prof = await one<{ roles: string[]; skills: string[]; looking_for: string; remote_pref: string }>(
      "select roles, skills, looking_for, remote_pref from profiles where user_id = $1", [id]);
    const list = rows.map((r, i) => `${i + 1}. ${r.title} | ${r.company} | ${r.location || "not stated"} | fit ${r.score}/10 | ${(r.reasons ?? []).slice(0, 3).join("; ")}`).join("\n");
    const prefs = `Target roles: ${(prof?.roles ?? []).join(", ")}\nSkills: ${(prof?.skills ?? []).slice(0, 15).join(", ")}\nLooking for: ${prof?.looking_for ?? "jobs"}\nRemote preference: ${prof?.remote_pref ?? "any"}`;
    const out = await runAi(db, cfg, id, "best_jobs", CREDIT_COST.best_jobs, AI_CAPS.best_jobs, async () => {
      const r = await pickBest(llm!, { list, preferences: prefs });
      return { value: r.value, tokensIn: r.tokensIn, tokensOut: r.tokensOut };
    });
    if (!out.ok) { sendAiError(res, out.error); return; }
    const seen = new Set<number>();
    const picks = out.value.picks.filter((p) => p.n <= rows.length && !seen.has(p.n) && seen.add(p.n)).map((p) => {
      const r = rows[p.n - 1];
      return { matchId: r.id, title: r.title, company: r.company, location: r.location, score: r.score, reason: p.reason };
    });
    res.json({ picks, charged: out.charged, creditCost: CREDIT_COST.best_jobs });
  });

  // ---------- Tailored resume (AI, credits) ----------
  // One tailor per person per match at a time. Without this, two parallel requests both read "no resume yet",
  // both pay, and only one result is kept. The second request is refused before any credit is reserved.
  const tailorInFlight = new Set<string>();
  app.post("/api/matches/:id/tailor", ...write, aiLimiter, async (req, res) => {
    if (!(await aiGate(req, res))) return;
    const id = U(req).id;
    const key = `${id}:${String(req.params.id)}`;
    if (tailorInFlight.has(key)) { res.status(409).json({ error: "tailor_in_progress" }); return; }
    tailorInFlight.add(key);
    try {
      const existing = await one<{ content: string; unverified: string[] }>("select content, unverified from tailored_resumes where match_id = $1 and user_id = $2", [req.params.id, id]);
      if (existing) { res.json({ content: existing.content, unverified: existing.unverified ?? [], charged: false, creditCost: CREDIT_COST.tailor }); return; }
      const m = await one<{ title: string; company: string; description: string; resume_text: string }>(
        "select j.title, j.company, j.description, p.resume_text from matches m join jobs j on j.id = m.job_id join profiles p on p.user_id = m.user_id where m.id = $1 and m.user_id = $2", [req.params.id, id]);
      if (!m) { res.status(404).json({ error: "not_found" }); return; }
      if (m.resume_text.length < 80) { res.status(400).json({ error: "resume_required" }); return; }
      const out = await runAi(db, cfg, id, "tailor", CREDIT_COST.tailor, AI_CAPS.tailor, async () => {
        const r = await tailor(llm!, { resume: fitTokens(m.resume_text, 5000), jobTitle: m.title, company: m.company, jobDescription: fitTokens(m.description, 1500) });
        return { value: r.value, tokensIn: r.tokensIn, tokensOut: r.tokensOut };
      });
      if (!out.ok) { sendAiError(res, out.error); return; }
      // Report any fact the output adds that the resume does not show. The list is stored with the resume.
      const unverified = out.value.unverified.length ? out.value.unverified : unverifiedFacts(m.resume_text, out.value.content);
      await db.query("insert into tailored_resumes (user_id, match_id, content, unverified) values ($1,$2,$3,$4::jsonb) on conflict (match_id) do nothing",
        [id, req.params.id, out.value.content, JSON.stringify(unverified)]);
      res.json({ content: out.value.content, unverified, charged: out.charged, creditCost: CREDIT_COST.tailor });
    } finally {
      tailorInFlight.delete(key);
    }
  });

  // ---------- Chat ----------
  app.get("/api/ai/chat", g.requireUser, async (req, res) => {
    const mode = String(req.query.mode ?? "resume");
    const messages = await chatHistory(db, U(req).id, mode);
    res.json({ mode, messages: messages.map((m) => ({ role: m.role, content: m.content, createdAt: m.created_at })), balance: await balance(db, U(req).id) });
  });

  app.post("/api/ai/chat", ...write, aiLimiter, async (req, res) => {
    if (!(await aiGate(req, res))) return;
    const b = (req.body ?? {}) as { mode?: unknown; message?: unknown };
    const r = await chatTurn(db, cfg, llm!, U(req).id, b.mode, b.message);
    if (!r.ok) {
      if (r.error === "bad_message") { res.status(400).json({ error: "bad_message" }); return; }
      sendAiError(res, r.error);
      return;
    }
    res.json({ reply: r.reply, blocked: r.blocked, charged: r.charged, creditCost: r.credits });
  });

  // ---------- Admin: niche requests and AI spend ----------
  app.get("/api/admin/niche-requests", g.requireUser, requireAdmin, async (req, res) => {
    const status = req.query.status === "added" ? "added" : req.query.status === "all" ? null : "open";
    const rows = await db.query(
      `select n.id, n.niche, n.countries, n.covered, n.status, n.email_sent as "emailSent", n.created_at as "createdAt", n.added_at as "addedAt",
         u.name, u.email from niche_requests n join users u on u.id = n.user_id
       where ($1::text is null or n.status = $1) order by n.created_at desc limit 300`, [status]);
    res.json({ supportEmail: cfg.supportEmail, mailConfigured: mailer.enabled, requests: rows });
  });

  /** Marks a niche as added and emails the person. Without mail the request is still marked; the admin tells them. */
  app.post("/api/admin/niche-requests/:id/added", ...write, requireAdmin, async (req, res) => {
    const row = await one<{ niche: string; email: string; name: string }>(
      `update niche_requests n set status = 'added', added_at = now() from users u
       where n.id = $1 and u.id = n.user_id and n.status = 'open' returning n.niche, u.email, u.name`, [req.params.id]);
    if (!row) { res.status(404).json({ error: "not_found" }); return; }
    let emailed = false;
    if (mailer.enabled) {
      try {
        await mailer.send(row.email, `Good news: ${row.niche} is now open on Get Me Deployed`,
          `Hi ${row.name.split(/\s+/)[0] || "there"},\n\nWe have added ${row.niche} to Get Me Deployed. Your matches for it will appear on your dashboard.\n\nOpen your dashboard: ${cfg.appUrl}/dashboard`);
        emailed = true;
      } catch (e) { console.error("niche added email failed:", (e as Error).message); }
    }
    res.json({ ok: true, emailed });
  });

  app.get("/api/admin/ai", g.requireUser, requireAdmin, async (_req, res) => {
    const month = new Date().toISOString().slice(0, 7);
    const spent = await one<{ spent_paise: number }>("select spent_paise from ai_budget where month = $1", [month]);
    const users = await one<{ n: string }>("select count(distinct user_id)::text as n from credit_grants where expires_at > now() and used < amount");
    const ceiling = (500 + 40 * Number(users?.n ?? 0)) * 100;
    const events = await db.query("select kind, detail, created_at as \"createdAt\" from ai_events order by created_at desc limit 20");
    const spentPaise = Number(spent?.spent_paise ?? 0);
    res.json({ month, spentRs: spentPaise / 100, ceilingRs: ceiling / 100, paused: spentPaise >= ceiling, activeCreditUsers: Number(users?.n ?? 0), events });
  });
}
