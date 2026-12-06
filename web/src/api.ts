/** Typed calls to the Get Me Deployed API. Shapes follow api/src (routes.ts, routes-relaunch.ts, plans.ts, intake). */

export type PlanId = "basic" | "plus";
export type Plan = { id: PlanId; name: string; pricePaise: number; maxRoles: number; tagline: string; features: string[] };
export type Country = { code: string; name: string; tz: string };
export type Business = { name: string; contactEmail: string; supportUpi: string; grievanceName: string; address: string };
export type BillingMode = "subscription" | "pass" | "mock" | "off";

export type PublicConfig = {
  plans: Plan[];
  creditPack: { name: string; pricePaise: number; credits: number; validDays: number; maxBalance: number };
  creditCosts: { resumeCheck: number; tailor: number; bestJobs: number; chatShort: number; chatLong: number };
  trialCredits: { credits: number; days: number; plan: string };
  plusMonthCredits: number;
  refund: { title: string; text: string };
  billingMode: BillingMode;
  googleClientId: string;
  emailLogin: boolean;
  whatsapp: string;
  telegram: { enabled: boolean; botUsername: string };
  ai: boolean;
  supportEmail: string;
  business: Business;
  domains: { name: string; roles: string[]; skills: string[] }[];
  cities: string[];
  countries: Country[];
  internshipRoles: string[];
  stats: { jobs: number; companies: number; sources: number };
  /** Which site answered: the admin site (ADMIN_HOST) shows only admin screens; the main site shows none. */
  site: { adminHostConfigured: boolean; onAdminHost: boolean };
  /** Pay by WhatsApp and UPI. Hidden (enabled false) once card checkout is live or when not configured. */
  manualPay?: { enabled: boolean; whatsappNumber: string; upiId: string; refundPolicy: string; payeeName: string };
};

export type User = { id: string; name: string; email: string; picture: string | null; isAdmin: boolean };

export type Profile = {
  telegramConnected: boolean; telegramAlerts: boolean; headline: string | null; domain: string | null;
  expectedSalary: number | null; salaryCurrency: string;
  roles: string[]; skills: string[]; locations: string[]; remoteOk: boolean; remotePref: "remote" | "hybrid" | "onsite" | "any";
  lookingFor: "jobs" | "internships" | "both"; experienceYears: number | null; fieldYears: number | null;
  homeCountry: string | null; workCountries: string[]; needsSponsorship: boolean; timezone: string;
  /** Telegram alerts per day. null = no limit (the default). */
  maxAlertsPerDay: number | null; emailDigest: boolean; promosOptIn: boolean;
  mobileNumber: string | null; mobileConsentAt: string | null;
  resumeFilename: string | null; resumeUploadedAt: string | null; hasResume: boolean;
  alertsPaused: boolean; gotJobAt: string | null; onboardedAt: string | null;
};

export type Subscription = {
  plan: PlanId; planName: string; status: string; provider: string; autoRenews: boolean; cancelAtPeriodEnd: boolean;
  periodStart: string | null; periodEnd: string | null;
};

export type Account = {
  user: User; profile: Profile; testPayments: boolean; subscription: Subscription | null;
  matches: { total: number; today: number; best: number | null };
};

export type Dashboard = {
  counts: { new: number; today: number; strong: number; saved: number; applied: number };
  week: { day: string; count: number }[];
  top: { id: string; score: number; title: string; company: string; location: string }[];
};

export type Match = {
  id: string; score: number; reasons: string[]; why: string | null; status: "new" | "applied" | "dismissed";
  feedback: "good" | "bad" | null; saved: boolean; createdAt: string; title: string; company: string; location: string; remote: boolean;
  url: string; salary: string | null; postedAt: string | null; active: boolean; jobType: "job" | "internship";
  scope: "country" | "region" | "worldwide" | "unknown"; countries: string[]; tailored: boolean;
};

export type Credits = {
  remaining: number; used: number; granted: number; nearestExpiry: string | null; packBalance: number; packCap: number;
  grants: { id: string; source: "trial" | "plus_month" | "pack"; amount: number; used: number; remaining: number; grantedAt: string; expiresAt: string }[];
};

export type Option = { value: string; label: string; group?: string };
export type Question = {
  key: string; label: string; kind: "single" | "multi" | "number" | "bool"; prompt: string;
  options: Option[] | null; max: number | null; value: unknown; answered: boolean; contradiction: boolean;
  foundText: string | null; prefilledText: string | null; confidence: "high" | "medium" | null;
};
export type IntakeView = { next: Question | null; questions: Question[]; complete: boolean; progress: { answered: number; total: number } };

export type ResumeGuess = { headline: string; roles: string[]; skills: string[]; locations: string[]; countries: string[]; experienceYears: number | null; fieldYears: number | null };
export type Preview = { count: number; strong: number; covered: boolean; roles: { role: string; count: number }[]; examples: { title: string; company: string; location: string; score: number; reasons: string[] }[] };
export type NicheRequest = { id: string; niche: string; countries: string[]; covered: boolean; status: "open" | "added"; createdAt: string; addedAt: string | null };

export type ResumeCheck = {
  score: number; subscores: { match: number; clarity: number; impact: number; skills: number }; strengths: string[]; fixes: string[];
};
export type ChatMessage = { role: "user" | "assistant"; content: string; createdAt: string };

export type PayCheckout = {
  mode: "subscription" | "pass" | "mock"; keyId?: string; subscriptionId?: string; orderId?: string; ref?: string;
  amountPaise: number; planName: string; prefill: { name: string; email: string };
};

/** Launch: manual pay (WhatsApp + UPI), receipts, free licences, feedback, analytics settings, admin money and analytics. */
export type ManualPayStatus = { enabled: boolean; eligible: boolean; reason: "not_available" | "india_only" | null };
export type ManualOrder = {
  code: string; product: "basic" | "plus" | "pack"; productName: string; amountPaise: number; priceText: string;
  whatsappUrl: string; upiId: string; upiNote: string; refundText: string; afterPayment: string;
  seller: Business; paidTo: string;
};
export type Receipt = {
  receiptNumber: number; issuedAt: string; issuedAtIst: string; accountEmail: string | null; item: string; amount: string;
  amountPaise: number; method: string; reference: string | null; paidTo: string; seller: Business; refundPolicy: string;
  refunded: boolean; refundedOn: string | null; plan: string | null; periodEnd: string | null; title: string;
};
export type FeedbackCategory = "confusing" | "broken" | "slow" | "idea" | "other";
export const FEEDBACK_CATEGORIES: { value: FeedbackCategory; label: string }[] = [
  { value: "confusing", label: "Confusing" }, { value: "broken", label: "Broken" }, { value: "slow", label: "Slow" },
  { value: "idea", label: "An idea" }, { value: "other", label: "Other" },
];
export type LicenceCode = { code: string; label: string };
export type LicenceBatch = { batchId: string; codes: LicenceCode[]; csv: string; warning: string };
export type LicenceRedeem = { ok: true; plan: PlanId | null; planName: string | null; endsAt: string | null; credits: number; text: string };
export type AdminGrantResult = { ok: true; ledgerId: string; receiptNumber: number; plan: PlanId | null; periodEnd: string | null; pack: boolean; credits: number };
export type ProductChoice = "basic" | "plus";
export type Health = { ok: boolean; db: "ok" | "down" | "none"; lastCollectionAt: string | null; version: string };

const MESSAGES: Record<string, string> = {
  code_not_valid: "That code is not valid. Check it, or ask for a new one.",
  one_licence_per_account: "This account already has a coupon. One coupon per account.",
  too_many_redeem_attempts: "Too many tries. Please wait an hour and try again.",
  india_only: "Pay-by-WhatsApp is for people in India. Card payment will be available for you when it opens.",
  not_available: "This is not available right now.",
  too_many_feedback: "You have sent a few reviews already. Thank you. Please try again later.",
  rating_1_to_5: "Please pick a rating from 1 to 5.",
  rating_or_comment: "Pick a rating or write a few words so we know what happened.",
  invalid_mobile: "That mobile number is not in the right form. Start with + and the country code, for example +91 98765 43210.",
  mobile_required: "Add your mobile number to finish. We use it to contact you about your account.",
  mobile_consent_required: "Tick the box to confirm we can use this number to contact you.",
  network: "Can't reach the server. Check your connection and try again.",
  rate: "Too many tries. Please wait a minute.",
  roles_required: "Add at least one job role you want.",
  invalid_experience: "Enter your years of experience as a number.",
  invalid_country: "One of the countries is not in our list.",
  invalid_timezone: "That time zone is not recognised.",
  invalid_answer: "That answer is not one we can use. Please check it and try again.",
  unknown_question: "That question is no longer open. Refresh the page and try again.",
  invalid_niche: "Enter a job role of 2 to 80 characters.",
  already_requested: "You have already asked for this niche.",
  no_file: "Choose a file first.",
  unsupported_file: "Please upload a PDF, DOCX or TXT file.",
  empty_resume: "We could not read any text in that file. If it is a scanned image, upload a typed PDF or DOCX instead.",
  unreadable_file: "We could not open that file. Try saving it again as PDF.",
  file_too_large: "That file is over 5 MB. Please upload a smaller one.",
  pdf_too_long: "That PDF has more than 40 pages. Please upload a shorter resume.",
  docx_too_large: "That Word file is too large to read. Save a simpler copy and try again.",
  docx_too_complex: "That Word file has too many parts for us to read safely. Save it again as PDF and retry.",
  extract_timeout: "Reading that file took too long. Try a smaller file, or save it again as PDF.",
  upload_limit: "You have reached today's resume uploads (5 a day). Please try again tomorrow.",
  resume_required: "Upload your resume first so we have something to work from.",
  no_matches: "You have no matches yet to pick from. New matches appear here as we find them.",
  billing_off: "Payments are not switched on yet. Please check back soon.",
  plan_required: "Choose a plan first. AI features are part of Basic and Plus.",
  already_subscribed: "You already have this plan or a higher one.",
  downgrade_at_period_end: "To move to a smaller plan, stop renewal and choose the new plan when this month ends.",
  pack_cap: "This purchase would take your pack above the maximum balance. Use some credits first.",
  payment_provider_error: "The payment service did not respond. Nothing was charged. Please try again.",
  bad_signature: "We could not verify that payment. If money was taken, it will be matched automatically within a few minutes. Otherwise email support.",
  telegram_disabled: "Telegram alerts are not switched on yet. Check back soon.",
  ai_not_configured: "AI features are not switched on yet.",
  ai_paused: "AI features are paused until next month. Your matches still work.",
  insufficient_credits: "You do not have enough AI credits for this. Top up in Plans.",
  rate_limited: "You have used many AI actions this hour. Please try again later.",
  ai_failed: "The AI could not answer just now. No credits were used. Please try again.",
  bad_message: "Write a message of up to 1,000 characters.",
  cancel_failed: "We could not reach the payment service to stop renewal. Please try again in a minute.",
  email_failed: "We could not send the email. Please try again.",
  too_many_codes: "Too many codes requested. Please wait a few minutes.",
  too_many_attempts: "Too many wrong codes for this email. Please wait 10 minutes and request a new code.",
  email_codes_full: "We cannot send sign-in codes right now. Please try again later.",
  email_login_disabled: "Email sign-in is not switched on yet.",
  invalid_email: "That email does not look right. Please check it.",
  invalid_code: "That code is wrong or expired. Check it, or request a new one.",
  terms_required: "Please agree to the Terms and Privacy Policy to continue.",
  age_confirmation_required: "Please confirm that you are 18 or older to continue.",
  too_many_failed_signins: "Too many failed sign-ins. Please wait 15 minutes and try again.",
  tailor_in_progress: "Your resume for this job is already being written. Wait a moment.",
  cannot_delete_admin: "An admin account cannot be deleted here.",
  confirm_email_mismatch: "The email you typed does not match this person.",
  google_account_conflict: "This email is already linked to a different Google account.",
  google_login_disabled: "Google sign-in is not switched on yet.",
  invalid_google_token: "Google sign-in did not go through. Please try again.",
  forbidden: "This page is only for the site owner.",
  not_found: "We could not find that. It may have been removed.",
  origin_not_allowed: "This page is not allowed to do that.",
  server_error: "Something went wrong on our side. Please try again.",
};

export class ApiError extends Error {
  constructor(public code: string, public status: number, message?: string) {
    super(message ?? MESSAGES[code] ?? "Something went wrong. Please try again.");
  }
}

/** The plain message for any error. */
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    const isForm = body instanceof FormData;
    res = await fetch(path, {
      method,
      headers: isForm || body === undefined ? undefined : { "Content-Type": "application/json" },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError("network", 0);
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    const code = res.status === 429 && !data.error ? "rate" : data.error ?? "server_error";
    throw new ApiError(code, res.status);
  }
  return data as T;
}

const qs = (params: Record<string, string>) => `?${new URLSearchParams(params).toString()}`;

export const api = {
  // Public and account
  config: () => call<PublicConfig>("GET", "/api/public/config"),
  account: () => call<Account>("GET", "/api/account"),
  saveProfile: (p: Record<string, unknown>) => call<{ profile: Profile }>("PUT", "/api/profile", p),
  uploadResume: (file: File) => {
    const f = new FormData();
    f.append("file", file);
    return call<{ guess: ResumeGuess; chars: number }>("POST", "/api/profile/resume", f);
  },
  deleteResume: () => call<void>("DELETE", "/api/profile/resume"),
  alerts: (b: { paused?: boolean; emailDigest?: boolean; telegramAlerts?: boolean; maxAlertsPerDay?: number | null; promosOptIn?: boolean }) =>
    call<{ profile: Profile }>("PATCH", "/api/account/alerts", b),
  gotJob: () => call<{ subscription: Subscription | null }>("POST", "/api/account/got-job", {}),
  lookingAgain: () => call<void>("POST", "/api/account/looking-again", {}),
  telegramLink: () => call<{ token: string; url: string; expiresAt: string }>("POST", "/api/account/telegram/link", {}),
  telegramDisconnect: () => call<{ profile: Profile }>("POST", "/api/account/telegram/disconnect", {}),
  deleteAccount: () => call<void>("DELETE", "/api/account"),
  /** Mobile number from the onboarding summary. consent: true when the number is new or changed. */
  saveMobile: (b: { mobileNumber: string; mobileConsent?: boolean }) => call<{ profile: Profile }>("PUT", "/api/account/mobile", b),
  logout: () => call<void>("POST", "/api/auth/logout", {}),
  exportUrl: "/api/account/export",

  // Intake (onboarding chat)
  intake: () => call<IntakeView>("GET", "/api/intake"),
  answer: (key: string, value: unknown) => call<{ ok: true; saved: string; next: Question | null; complete: boolean }>("POST", "/api/intake/answer", { key, value }),
  intakeSummary: () => call<{ items: { key: string; label: string; value: unknown; contradiction: boolean }[]; complete: boolean }>("GET", "/api/intake/summary"),

  // Matches and supply
  matches: (status: "new" | "applied" | "dismissed" | "saved") => call<{ matches: Match[]; subscribed: boolean }>("GET", `/api/matches${qs({ status })}`),
  dashboard: () => call<Dashboard>("GET", "/api/dashboard"),
  preview: () => call<Preview>("GET", "/api/matches/preview"),
  updateMatch: (id: string, b: { status?: "new" | "applied" | "dismissed"; feedback?: "good" | "bad"; saved?: boolean }) => call<{ ok: true }>("PATCH", `/api/matches/${encodeURIComponent(id)}`, b),
  tailor: (id: string) => call<{ content: string; unverified: string[]; charged: boolean; creditCost: number }>("POST", `/api/matches/${encodeURIComponent(id)}/tailor`, {}),
  tailored: (id: string) => call<{ content: string; createdAt: string; title: string; company: string; url: string; unverified: string[] }>("GET", `/api/matches/${encodeURIComponent(id)}/tailor`),
  tailorWordUrl: (id: string) => `/api/matches/${encodeURIComponent(id)}/tailor.docx`,

  // Niche requests
  requestNiche: (niche: string, countries?: string[]) =>
    call<{ id: string; status: string; covered: boolean; duplicate: boolean; emailed?: boolean; willAddWithin24h: boolean; message: string }>(
      "POST", "/api/niche-requests", { niche, countries }),
  nicheRequests: () => call<{ requests: NicheRequest[] }>("GET", "/api/niche-requests"),

  // Credits and billing
  credits: () => call<Credits>("GET", "/api/credits"),
  billing: () => call<{ mode: BillingMode; subscription: Subscription | null; history: Subscription[]; payments: { id: string; amountPaise: number; status: string; at: string }[] }>("GET", "/api/billing"),
  checkout: (plan: PlanId) => call<PayCheckout>("POST", "/api/billing/checkout", { plan }),
  confirmPlan: (b: Record<string, string>) => call<{ subscription: Subscription }>("POST", "/api/billing/confirm", b),
  cancelRenewal: () => call<{ subscription: Subscription | null }>("POST", "/api/billing/cancel", { reason: "user" }),
  packCheckout: () => call<{ mode: "pass" | "mock"; keyId?: string; orderId?: string; ref?: string; amountPaise: number; credits: number }>("POST", "/api/credits/pack/checkout", {}),
  confirmPack: (b: Record<string, string>) => call<Credits>("POST", "/api/credits/pack/confirm", b),

  // AI (credits)
  resumeCheck: () => call<{ check: { result: ResumeCheck; createdAt: string } | null; creditCost: number }>("GET", "/api/ai/resume-check"),
  runResumeCheck: (targetRole: string) => call<{ result: ResumeCheck; charged: boolean; creditCost: number }>("POST", "/api/ai/resume-check", { targetRole: targetRole || undefined }),
  bestJobs: () => call<{ picks: { matchId: string; title: string; company: string; location: string; score: number; reason: string }[]; charged: boolean; creditCost: number }>("POST", "/api/ai/best-jobs", {}),
  chat: (mode: "resume" | "interview") => call<{ mode: string; messages: ChatMessage[]; balance: number }>("GET", `/api/ai/chat${qs({ mode })}`),
  send: (mode: "resume" | "interview", message: string) => call<{ reply: string; blocked: boolean; charged: boolean; creditCost: number }>("POST", "/api/ai/chat", { mode, message }),

  // Launch: manual pay, receipts, licences, feedback, analytics settings
  launch: {
    health: () => call<Health>("GET", "/api/health"),
    manualPayStatus: () => call<ManualPayStatus>("GET", "/api/manual-pay/status"),
    manualOrder: (product: "basic" | "plus" | "pack") => call<ManualOrder>("POST", "/api/manual-pay/orders", { product }),
    receipts: () => call<{ receipts: { id: string; receiptNumber: number; createdAt: string; product: string; method: string; amountPaise: number }[] }>("GET", "/api/receipts"),
    receipt: (id: string) => call<{ receipt: Receipt }>("GET", `/api/receipts/${encodeURIComponent(id)}`),
    redeemLicence: (code: string) => call<LicenceRedeem>("POST", "/api/licences/redeem", { code }),
    sendFeedback: (b: { category: FeedbackCategory; rating?: number; comment?: string; page?: string; consentQuote?: boolean }) => call<{ ok: true }>("POST", "/api/feedback", b),
    analyticsSettings: () => call<{ enabled: boolean; respectsDoNotTrack: boolean; respectsGpc: boolean }>("GET", "/api/analytics/settings"),
    setAnalytics: (enabled: boolean) => call<{ enabled: boolean }>("PATCH", "/api/analytics/settings", { enabled }),
    /** Browser events only: page_view (signed in), apply_link_click, whatsapp_pay_click. Others are refused quietly. */
    event: (name: "page_view" | "apply_link_click" | "whatsapp_pay_click", props?: { route?: string; plan?: string }) =>
      call<void>("POST", "/api/analytics/event", { name, props }),
    reportError: (b: { message: string; source?: "window" | "promise" | "boundary"; route?: string }) => call<void>("POST", "/api/client-errors", b),
  },

  // Admin
  admin: {
    lookup: (email: string) => call<{ user: { id: string; email: string; name: string; createdAt: string; homeCountry: string | null; analyticsOff: boolean };
      liveSubscription: { plan: PlanId; provider: string; status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
      aiCreditsLeft: number; ledger: { id: string; receiptNumber: number; kind: string; product: string | null; method: string; amountPaise: number; reference: string | null; createdAt: string; periodEnd: string | null }[] }>(
      "GET", `/api/admin/payments/lookup${qs({ email })}`),
    /** Confirm step: the admin must type the same email again (confirmEmail) and set confirmed. Server refuses otherwise. */
    grant: (b: { email: string; confirmEmail: string; confirmed: true; plan?: ProductChoice; pack?: boolean; days?: number; method: "upi" | "bank" | "free";
      reference?: string; orderCode?: string; amountPaise: number; note?: string }) => call<AdminGrantResult>("POST", "/api/admin/payments/grant", b),
    revoke: (b: { grantId: string; reason: string; confirmEmail: string; confirmed: true }) => call<{ ok: true; ledgerId: string; receiptNumber: number }>("POST", "/api/admin/payments/revoke", b),
    refund: (b: { grantId: string; reference: string; note?: string; confirmEmail: string; confirmed: true; sameAccount: true }) =>
      call<{ ok: true; ledgerId: string; receiptNumber: number; refundDueBy: string }>("POST", "/api/admin/payments/refund", b),
    ledger: (limit = 100) => call<{ rows: Record<string, unknown>[] }>("GET", `/api/admin/payments/ledger${qs({ limit: String(limit) })}`),
    paymentSummary: () => call<{ months: { month: string; payments: number; netPaise: string; refunds: number }[]; note: string }>("GET", "/api/admin/payments/summary"),
    ledgerCsvUrl: "/api/admin/payments/ledger.csv",
    /** Coupons. Left-out fields take the server defaults: Plus, 30 days, no AI credits, redeem for 14 days. */
    createLicences: (b: { plan?: PlanId; days?: number; credits?: number; redeemBy?: string; labels: string[] }) => call<LicenceBatch>("POST", "/api/admin/licences", b),
    licences: () => call<{ batches: Record<string, unknown>[]; codes: Record<string, unknown>[] }>("GET", "/api/admin/licences"),
    disableLicence: (id: string) => call<{ ok: true }>("POST", `/api/admin/licences/${encodeURIComponent(id)}/disable`, {}),
    feedback: (limit = 100) => call<{ rows: { id: string; rating: number | null; category: FeedbackCategory; comment: string; page: string; consentQuote: boolean; createdAt: string; email: string | null; freeAccess: boolean }[] }>(
      "GET", `/api/admin/feedback${qs({ limit: String(limit) })}`),
    feedbackCsvUrl: "/api/admin/feedback.csv",
    audit: (limit = 200) => call<{ rows: { id: number; adminEmail: string; action: string; target: string; before: unknown; after: unknown; createdAt: string }[] }>("GET", `/api/admin/audit${qs({ limit: String(limit) })}`),
    errors: () => call<{ rows: { source: string; route: string; status: number | null; message: string; createdAt: string; requestId: string | null }[] }>("GET", "/api/admin/errors"),
    analytics: () => call<Record<string, any>>("GET", "/api/admin/analytics"),
    /** First-party usage numbers (api/src/telemetry-routes.ts). */
    telemetry: <T = Record<string, any>>(what: "actives" | "retention" | "funnel" | "pageviews" | "buttons" | "signins" | "ai", params: Record<string, string> = {}) =>
      call<T>("GET", `/api/admin/telemetry/${what}${Object.keys(params).length ? qs(params) : ""}`),
    telemetryCsvUrl: (table: "signins" | "ai" | "events") => `/api/admin/telemetry/export.csv?table=${table}`,

    // Existing admin screens (overview, sources, users, niche requests, AI)
    overview: () => call<Record<string, any>>("GET", "/api/admin/overview"),
    sources: () => call<{ kinds: string[]; sources: any[] }>("GET", "/api/admin/sources"),
    addSource: (b: { kind: string; token: string; company: string }) => call("POST", "/api/admin/sources", b),
    toggleSource: (id: string, enabled: boolean) => call("PATCH", `/api/admin/sources/${id}`, { enabled }),
    users: () => call<{ users: any[] }>("GET", "/api/admin/users"),
    pauseUserAlerts: (id: string, paused: boolean) => call<{ ok: true }>("PATCH", `/api/admin/users/${id}/alerts`, { paused }),
    deleteUser: (id: string, confirmEmail: string) => call<{ ok: true }>("DELETE", `/api/admin/users/${id}`, { confirmEmail }),
    niches: (status: "open" | "added" | "all") => call<{ supportEmail: string; mailConfigured: boolean; requests: any[] }>("GET", `/api/admin/niche-requests${qs({ status })}`),
    markAdded: (id: string) => call<{ ok: true; emailed: boolean }>("POST", `/api/admin/niche-requests/${encodeURIComponent(id)}/added`, {}),
    ai: () => call<{ month: string; spentRs: number; ceilingRs: number; paused: boolean; activeCreditUsers: number; events: any[] }>("GET", "/api/admin/ai"),
  },
};

/** The consent line shown wherever a mobile number is collected. Same wording as the server's MOBILE_CONSENT_TEXT. */
export const MOBILE_CONSENT_TEXT = "We use your mobile number to contact you about your account and, when they are ready, WhatsApp alerts. We never share it.";
/** Digits, +, spaces and the usual separators, as typed. Matches what the server accepts once separators are removed. */
export const mobileKey = (v: string) => v.replace(/[\s\-.()]/g, "");

export const rupees = (paise: number) => `Rs ${Math.round(paise / 100).toLocaleString("en-IN")}`;
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return "just now";
  if (h < 24) return `${Math.floor(h)}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

declare global {
  interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: unknown) => void): void } }
}

let razorpayLoad: Promise<void> | null = null;
/** Loads Razorpay Checkout once. Rejects with a plain error when the script cannot load. */
export function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayLoad) {
    razorpayLoad = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve();
      s.onerror = () => { razorpayLoad = null; reject(new ApiError("payment_provider_error", 0)); };
      document.body.appendChild(s);
    });
  }
  return razorpayLoad;
}

// ---------- Telemetry: POST /api/t (first party). Element and route are names, never text, values, ids or URLs. ----------
// The server enforces the same rules, drops anything else, and stores nothing when DNT or GPC is on.
type TrackName = "page_view" | "click" | "ai_open" | "plan_view" | "signup_start";
type TrackEvent = { n: TrackName; p?: { el?: string; route?: string } };
const trackQueue: TrackEvent[] = [];
let trackTimer: number | undefined;

const trackOff = () =>
  typeof navigator !== "undefined" && (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true);

function flushTrack() {
  trackTimer = undefined;
  const events = trackQueue.splice(0, 20); // the server takes at most 20 per call
  if (events.length === 0) return;
  void fetch("/api/t", {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true,
    body: JSON.stringify({ events }),
  }).catch(() => {});
  if (trackQueue.length) trackTimer = window.setTimeout(flushTrack, 0);
}

/** Queues one event and sends the queue in a batch after about 1.5 seconds. `el` must be a short slug such as "save_job". */
export function track(n: TrackName, el?: string, route?: string) {
  if (trackOff()) return;
  if (el !== undefined && !/^[a-z0-9_.-]{1,60}$/.test(el)) return;
  trackQueue.push({ n, p: { ...(el ? { el } : {}), ...(route ? { route } : {}) } });
  if (trackTimer === undefined) trackTimer = window.setTimeout(flushTrack, 1500);
}
