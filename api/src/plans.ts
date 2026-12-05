/** The two plans. Prices are in paise and include GST. Change here and in the Razorpay dashboard together. */
export type PlanId = "basic" | "plus";

export type Plan = {
  id: PlanId;
  name: string;
  pricePaise: number;
  /** Niches (target roles) the plan follows. Basic 1, Plus up to 3. */
  maxRoles: number;
  tagline: string;
  features: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  basic: {
    id: "basic", name: "Basic", pricePaise: 9900, maxRoles: 1,
    tagline: "One niche, watched every day.",
    features: [
      "1 niche (a job role), switch any time",
      "Jobs in the countries you choose, not only India",
      "Every match scored 1 to 10 with reasons",
      "Instant Telegram alerts; email alerts bundled at most every 2 hours",
      "Morning summary at 9 AM in your time zone",
      "20 AI credits once, valid 14 days, for the Resume Check and Build Score",
    ],
  },
  plus: {
    id: "plus", name: "Plus", pricePaise: 19900, maxRoles: 3,
    tagline: "Up to three niches, with AI credits each month.",
    features: [
      "Up to 3 niches, switch any time",
      "Everything in Basic",
      "50 AI credits each billing month (they do not roll over)",
    ],
  },
};

export const PLAN_ORDER: PlanId[] = ["basic", "plus"];
// Object.hasOwn, not `in`: "constructor" and other prototype keys must not count as plans.
export const isPlanId = (v: unknown): v is PlanId => typeof v === "string" && Object.hasOwn(PLANS, v);
export const planRank = (p: PlanId) => PLAN_ORDER.indexOf(p);

/** Morning summary: 09:00 in the user's own time zone. */
export const DIGEST_MINUTES_LOCAL = 9 * 60;

/** Instant alerts per user per local day can be set from 1 to this many. The default is 5. */
export const ALERTS_PER_DAY_MIN = 1;
export const ALERTS_PER_DAY_MAX = 10;
export const ALERTS_PER_DAY_DEFAULT = 10;

/** Only matches at or above this score are sent as alerts. Lower ones stay on the dashboard. */
export const NOTIFY_MIN_SCORE = 6;
export const STORE_MIN_SCORE = 5;
/** The morning summary lists at most this many jobs. */
export const DIGEST_MAX_JOBS = 5;
/** New-match emails are bundled: at most one email every this many minutes. Telegram is immediate. */
export const EMAIL_BUNDLE_MINUTES = 120;

/** Clamps a user-supplied daily limit into 1..10. Anything that is not a number falls back to the default. */
export function clampAlertsPerDay(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return ALERTS_PER_DAY_DEFAULT;
  return Math.min(ALERTS_PER_DAY_MAX, Math.max(ALERTS_PER_DAY_MIN, Math.round(n)));
}

// ---------- AI credits ----------

export const BASIC_TRIAL_CREDITS = 20;
export const BASIC_TRIAL_DAYS = 14;
export const PLUS_MONTH_CREDITS = 50;

export const CREDIT_PACK = {
  name: "AI Resume Check and Build Score pack",
  pricePaise: 49900,
  credits: 500,
  validDays: 90,
  /** A purchase is refused when it would take the pack balance above this. */
  maxBalance: 1500,
};

/** Credits per action. Chat costs 1 for a short context and 2 for a longer one (see chat.ts). */
export const CREDIT_COST = {
  resume_check: 3,
  tailor: 4,
  best_jobs: 4,
  chat_short: 1,
  chat_long: 2,
} as const;

/** Hard caps per call, in tokens. Input is checked before the call, output is limited by max_tokens. */
export const AI_CAPS = {
  resume_check: { input: 8000, output: 2000 },
  tailor: { input: 8000, output: 2500 },
  best_jobs: { input: 14000, output: 2000 },
  chat: { input: 8000, output: 800 },
} as const;

/** Each person may start at most this many AI actions in any rolling hour (failed ones count too). */
export const AI_ACTIONS_PER_HOUR = 30;

/** Monthly AI spend ceiling: Rs 40 per user who holds active AI credits, plus Rs 500. */
export const AI_CEILING_PER_USER_RS = 40;
export const AI_CEILING_BASE_RS = 500;

/** Claude Haiku 5.5 list price, US dollars per million tokens. Converted at AI_USD_INR. */
export const AI_PRICE_USD_PER_MTOK = { in: 0.10, out: 0.50 };
