import type { Db } from "../db.js";
import { CORE_KEYS, domainFor, labelFor, listQuestions, nextQuestion, profilePatch, validate, type IntakeCtx, type Question } from "./questions.js";
import type { ResumeParse } from "./parse.js";
import type { LookingFor } from "../match.js";

/** Columns the intake may write on profiles. Whitelisted: the names below are never taken from input. */
const COLUMNS = new Set(["looking_for", "roles", "headline", "experience_years", "field_years", "skills", "home_country", "work_countries",
  "needs_sponsorship", "remote_pref", "remote_ok", "locations", "timezone", "expected_salary", "salary_currency", "domain"]);

/** Loads what is saved for this person: answers, the resume reading and the profile (as pre-fill fallback). */
export async function loadContext(db: Db, userId: string): Promise<IntakeCtx> {
  const answers: Record<string, unknown> = {};
  for (const r of await db.query<{ question_key: string; value: unknown }>("select question_key, value from intake_answers where user_id = $1", [userId])) {
    answers[r.question_key] = r.value;
  }
  const p = (await db.query<Record<string, unknown>>(
    `select roles, skills, locations, experience_years::float8 as experience_years, field_years::float8 as field_years, home_country, work_countries,
       needs_sponsorship, timezone, remote_pref, looking_for, expected_salary::float8 as expected_salary, resume_parse from profiles where user_id = $1`, [userId]))[0] ?? {};
  return {
    answers,
    parse: (p.resume_parse as ResumeParse | null) ?? null,
    profile: {
      roles: (p.roles as string[]) ?? [], skills: (p.skills as string[]) ?? [], locations: (p.locations as string[]) ?? [],
      experience_years: Number(p.experience_years ?? 0), field_years: p.field_years == null ? null : Number(p.field_years),
      home_country: (p.home_country as string) ?? "", work_countries: (p.work_countries as string[]) ?? [],
      needs_sponsorship: !!p.needs_sponsorship, timezone: (p.timezone as string) ?? "Asia/Kolkata", remote_pref: (p.remote_pref as string) ?? "any",
      looking_for: ((p.looking_for as LookingFor) ?? "jobs"), expected_salary: p.expected_salary == null ? null : Number(p.expected_salary),
    },
  };
}

/** Copies the profile into the saved set-up answers (used when the profile page saves everything at once). */
export async function syncAnswers(db: Db, userId: string) {
  await db.query("delete from intake_answers where user_id = $1 and question_key like 'contradiction:%'", [userId]);
  const ctx = await loadContext(db, userId);
  const p = ctx.profile;
  const values: Record<string, unknown> = {
    looking_for: p.looking_for, roles: p.roles, total_years: p.experience_years, skills: p.skills, home_country: p.home_country || null,
    work_countries: p.work_countries, remote_pref: p.remote_pref, locations: p.locations, expected_salary: p.expected_salary ?? 0, timezone: p.timezone,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value === null) continue;
    await db.query(
      `insert into intake_answers (user_id, question_key, value) values ($1, $2, $3::jsonb)
       on conflict (user_id, question_key) do update set value = excluded.value, answered_at = now()`,
      [userId, key, JSON.stringify(value)]);
  }
}

export const isComplete = (ctx: IntakeCtx) => CORE_KEYS.every((k) => k in ctx.answers) && !nextQuestion(ctx);

/** The intake as the page shows it: the next question, every applicable question with its state, and progress. */
export async function intakeView(db: Db, userId: string) {
  const ctx = await loadContext(db, userId);
  const questions = listQuestions(ctx);
  const next = nextQuestion(ctx);
  const core = questions.filter((q) => !q.contradiction);
  return {
    next: next ? present(next) : null,
    questions: questions.map(present),
    complete: isComplete(ctx),
    progress: { answered: core.filter((q) => q.answered).length, total: core.length },
  };
}

function present(q: Question) {
  return {
    key: q.key, label: labelFor(q.key), kind: q.kind, prompt: q.prompt, options: q.options ?? null, max: q.max ?? null,
    value: q.value, answered: q.answered, contradiction: q.contradiction,
    foundText: q.foundText, prefilledText: q.foundText ? `We found ${q.foundText}. Right?` : null, confidence: q.confidence,
  };
}

/** Saves one answer, writes it to the profile, and reports what comes next. Editing any answer works the same way. */
export async function saveAnswer(db: Db, userId: string, key: unknown, raw: unknown) {
  if (typeof key !== "string") return { ok: false as const, error: "unknown_question" };
  const ctx = await loadContext(db, userId);
  const checked = validate(ctx, key, raw);
  if (!checked.ok) return checked;
  await db.query(
    `insert into intake_answers (user_id, question_key, value) values ($1, $2, $3::jsonb)
     on conflict (user_id, question_key) do update set value = excluded.value, answered_at = now()`,
    [userId, key, JSON.stringify(checked.value)]);
  ctx.answers[key] = checked.value;
  await db.query("insert into profiles (user_id) values ($1) on conflict do nothing", [userId]);

  const patch: Record<string, unknown> = profilePatch(ctx, key, checked.value);
  if (key === "roles") patch.domain = domainFor(checked.value as string[]);
  const cols = Object.keys(patch).filter((c) => COLUMNS.has(c));
  if (cols.length) {
    await db.query(
      `update profiles set ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = now() where user_id = $1`,
      [userId, ...cols.map((c) => patch[c])]);
  }
  const complete = isComplete(ctx);
  // Onboarding is finished only with a mobile number on file too (see PUT /api/account/mobile).
  if (complete) await db.query("update profiles set onboarded_at = coalesce(onboarded_at, now()) where user_id = $1 and mobile_number is not null", [userId]);
  const next = nextQuestion(ctx);
  return { ok: true as const, saved: key, next: next ? present(next) : null, complete };
}

/** Summary for the review step: every answer with its label, and an edit link (the key) for each. */
export async function intakeSummary(db: Db, userId: string) {
  const ctx = await loadContext(db, userId);
  const items = listQuestions(ctx).filter((q) => q.answered).map((q) => ({ key: q.key, label: labelFor(q.key), value: ctx.answers[q.key], contradiction: q.contradiction }));
  return { items, complete: isComplete(ctx) };
}
