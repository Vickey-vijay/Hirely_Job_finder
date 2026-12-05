import type { PlanId } from "./plans.js";

export type BillingMode = "subscription" | "pass" | "mock" | "off";

export type Config = {
  googleClientId: string; // empty = Google login disabled
  jwtSecret: string;
  databaseUrl: string; // empty = embedded dev database
  allowedOrigins: string[];
  /**
   * Host name of the separate admin site (ADMIN_HOST, e.g. admin.getmedeployed.in). Empty = admin stays on the main
   * site at /admin. When set: /api/admin answers only for this Host, and the main site has no admin screens.
   */
  adminHost: string;
  appUrl: string; // public address of the website, used in links we send
  port: number;
  production: boolean;
  smtp?: { host: string; port: number; user: string; pass: string; from: string };
  adminEmails: string[];
  /** Manual testers (TESTER_EMAILS): may make no-money test purchases while mock payments are on. No admin rights. */
  testerEmails: string[];
  /** Where billing, refund and bug emails go. SUPPORT_EMAIL, else the first ADMIN_EMAILS entry. */
  supportEmail: string;
  /** Email sign-in codes that may be sent per day, across all addresses (EMAIL_CODES_PER_DAY, default 500). */
  emailCodesPerDay: number;
  billingMode: BillingMode;
  razorpay?: { keyId: string; keySecret: string; webhookSecret: string; planIds: Partial<Record<PlanId, string>> };
  telegram?: { token: string; botUsername: string; webhookSecret: string };
  /** Claude (AI credits). Empty key = AI off everywhere. */
  llm?: { apiKey: string; model: string; usdInr: number };
  ingestEnabled: boolean;
  business: { name: string; contactEmail: string; supportUpi: string; grievanceName: string; address: string };
  /**
   * Manual payments (WhatsApp + UPI) while Razorpay is not live. Enabled only when PAY_WHATSAPP is set and
   * Razorpay is not configured. India-only is enforced per person on the server.
   */
  manualPay: { enabled: boolean; whatsappNumber: string; upiId: string };
  /** Legal name of the founder shown as "Paid to" on receipts (PAYEE_LEGAL_NAME). */
  payeeName: string;
  /** Global AI spend cap per day in rupees (AI_DAILY_CAP_RS, default 300). Once reached, AI pauses until midnight IST. */
  aiDailyCapRs: number;
};

/**
 * Mock payments in production work only for people the owner lists: ADMIN_EMAILS and TESTER_EMAILS.
 * (Testers were allowed by the owner on 29 Nov 2026. Empty TESTER_EMAILS before taking real payments.)
 * Outside production, mock payments work for everyone (local development and demos).
 */
export function mockPaymentsFor(cfg: Pick<Config, "billingMode" | "production" | "adminEmails" | "testerEmails">, email: string): boolean {
  if (cfg.billingMode !== "mock") return false;
  const who = email.trim().toLowerCase();
  return !cfg.production || cfg.adminEmails.includes(who) || cfg.testerEmails.includes(who);
}

/** A bare host name in lower case (no scheme, path or port), or "" when the value is not a host name. */
export function normaliseHost(raw: string): string {
  const h = raw.trim().toLowerCase();
  if (!h) return "";
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(h) ? h : "";
}

/** Reads and validates environment. Throws with a clear message so misconfiguration fails fast. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const problems: string[] = [];
  const v = (k: string) => (env[k] ?? "").trim();
  const production = env.NODE_ENV === "production";
  const googleClientId = v("GOOGLE_CLIENT_ID");
  const jwtSecret = v("JWT_SECRET");
  const databaseUrl = v("DATABASE_URL");

  if (googleClientId && !googleClientId.endsWith(".apps.googleusercontent.com")) {
    problems.push("GOOGLE_CLIENT_ID must end with .apps.googleusercontent.com (or leave it empty to disable Google login)");
  }
  if (jwtSecret.length < 32) problems.push("JWT_SECRET must be at least 32 characters");
  // Empty is fine in development (an embedded database is used). Production must point at a real server.
  if (databaseUrl ? !/^postgres(ql)?:\/\//.test(databaseUrl) : production) {
    problems.push("DATABASE_URL must be a postgres:// connection string" + (production ? " (required in production)" : ""));
  }

  let smtp: Config["smtp"];
  if (v("SMTP_HOST")) {
    smtp = { host: v("SMTP_HOST"), port: Number(v("SMTP_PORT") || 587), user: v("SMTP_USER"), pass: v("SMTP_PASS"), from: v("MAIL_FROM") };
    if (!smtp.user || !smtp.pass || !smtp.from) problems.push("SMTP_HOST is set, so SMTP_USER, SMTP_PASS and MAIL_FROM are required");
  }
  if (production && !smtp && !googleClientId) {
    console.warn("WARNING: nobody can sign in yet. Set GOOGLE_CLIENT_ID and/or SMTP_HOST (with SMTP_USER, SMTP_PASS, MAIL_FROM) in .env.");
  }

  // ---- Payments ----
  let razorpay: Config["razorpay"];
  if (v("RAZORPAY_KEY_ID")) {
    razorpay = {
      keyId: v("RAZORPAY_KEY_ID"),
      keySecret: v("RAZORPAY_KEY_SECRET"),
      webhookSecret: v("RAZORPAY_WEBHOOK_SECRET"),
      planIds: { basic: v("RAZORPAY_PLAN_BASIC") || undefined, plus: v("RAZORPAY_PLAN_PLUS") || undefined },
    };
    if (!razorpay.keySecret) problems.push("RAZORPAY_KEY_ID is set, so RAZORPAY_KEY_SECRET is required");
    if (production && !razorpay.webhookSecret) problems.push("RAZORPAY_WEBHOOK_SECRET is required in production");
  }
  const wanted = v("BILLING_MODE").toLowerCase(); // optional override: subscription | pass | mock | off
  const allPlans = !!(razorpay?.planIds.basic && razorpay.planIds.plus);
  let billingMode: BillingMode = "off";
  if (razorpay) billingMode = wanted === "pass" ? "pass" : allPlans ? "subscription" : "pass";
  else if (v("ALLOW_MOCK_PAYMENTS") === "true") billingMode = "mock";
  if (wanted === "off") billingMode = "off";
  if (wanted === "subscription" && !allPlans) problems.push("BILLING_MODE=subscription needs RAZORPAY_PLAN_BASIC and RAZORPAY_PLAN_PLUS");

  // ---- Telegram (free Bot API). Empty token = Telegram is off everywhere. ----
  let telegram: Config["telegram"];
  if (v("TELEGRAM_BOT_TOKEN")) {
    telegram = { token: v("TELEGRAM_BOT_TOKEN"), botUsername: v("TELEGRAM_BOT_USERNAME").replace(/^@/, ""), webhookSecret: v("TELEGRAM_WEBHOOK_SECRET") };
    if (!telegram.botUsername) problems.push("TELEGRAM_BOT_TOKEN is set, so TELEGRAM_BOT_USERNAME is required");
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(telegram.webhookSecret)) problems.push("TELEGRAM_WEBHOOK_SECRET is required when TELEGRAM_BOT_TOKEN is set (16+ letters, digits, _ or -)");
  }

  const emailCodesPerDay = v("EMAIL_CODES_PER_DAY") ? Number(v("EMAIL_CODES_PER_DAY")) : 500;
  if (!Number.isInteger(emailCodesPerDay) || emailCodesPerDay < 1) problems.push("EMAIL_CODES_PER_DAY must be a whole number of 1 or more (default 500)");

  const usdInr = v("AI_USD_INR") ? Number(v("AI_USD_INR")) : 90;
  if (!Number.isFinite(usdInr) || usdInr <= 0) problems.push("AI_USD_INR must be a positive number (default 90)");

  // ---- Manual payments (WhatsApp + UPI) while Razorpay KYC is pending ----
  const payWhatsapp = v("PAY_WHATSAPP").replace(/[\s+]/g, "");
  const payUpi = v("PAY_UPI_ID");
  const payeeName = v("PAYEE_LEGAL_NAME");
  const manualOn = !!payWhatsapp && !razorpay;
  if (payWhatsapp && !/^\d{10,15}$/.test(payWhatsapp)) problems.push("PAY_WHATSAPP must be digits with the country code, for example 919876543210");
  if (payUpi && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/.test(payUpi)) problems.push("PAY_UPI_ID must look like name@bank");
  if (manualOn) {
    // Consumer Protection (E-Commerce) Rules 2020: seller name, address, contact and grievance officer must be visible before taking money.
    const missing = [!payeeName && "PAYEE_LEGAL_NAME", !v("BUSINESS_ADDRESS") && "BUSINESS_ADDRESS", !v("CONTACT_EMAIL") && "CONTACT_EMAIL", !v("GRIEVANCE_NAME") && "GRIEVANCE_NAME"].filter(Boolean);
    if (missing.length) problems.push("PAY_WHATSAPP is set, so these are required (seller and grievance details): " + missing.join(", "));
  }
  const aiDailyCapRs = v("AI_DAILY_CAP_RS") ? Number(v("AI_DAILY_CAP_RS")) : 300;
  if (!Number.isFinite(aiDailyCapRs) || aiDailyCapRs <= 0) problems.push("AI_DAILY_CAP_RS must be a positive number (default 300)");

  const adminHost = normaliseHost(v("ADMIN_HOST"));
  if (v("ADMIN_HOST") && !adminHost) problems.push("ADMIN_HOST must be a host name only, for example admin.getmedeployed.in");

  const allowedOrigins = (v("ALLOWED_ORIGINS") || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean);
  // The admin site's own origin is always accepted when ADMIN_HOST is set (https in production, http also in development).
  if (adminHost) {
    for (const o of production ? [`https://${adminHost}`] : [`https://${adminHost}`, `http://${adminHost}`]) {
      if (!allowedOrigins.includes(o)) allowedOrigins.push(o);
    }
  }
  if (problems.length) throw new Error("Config error:\n - " + problems.join("\n - "));

  const emailList = (k: string) => v(k).toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const adminEmails = emailList("ADMIN_EMAILS");
  const testerEmails = emailList("TESTER_EMAILS");
  return {
    googleClientId, jwtSecret, databaseUrl, allowedOrigins, adminHost,
    appUrl: (v("APP_URL") || allowedOrigins[0]).replace(/\/$/, ""),
    port: Number(v("PORT") || 4000),
    production, smtp,
    adminEmails,
    testerEmails,
    supportEmail: (v("SUPPORT_EMAIL") || adminEmails[0] || "").toLowerCase(),
    emailCodesPerDay,
    billingMode, razorpay, telegram,
    llm: v("ANTHROPIC_API_KEY") ? { apiKey: v("ANTHROPIC_API_KEY"), model: v("LLM_MODEL") || "claude-haiku-5-5", usdInr } : undefined,
    ingestEnabled: v("INGEST_ENABLED") !== "false",
    business: {
      name: v("BUSINESS_NAME") || "Get Me Deployed",
      contactEmail: v("CONTACT_EMAIL"),
      supportUpi: v("SUPPORT_UPI"),
      grievanceName: v("GRIEVANCE_NAME"),
      address: v("BUSINESS_ADDRESS"),
    },
    manualPay: { enabled: manualOn, whatsappNumber: manualOn ? payWhatsapp : "", upiId: manualOn ? payUpi : "" },
    payeeName,
    aiDailyCapRs,
  };
}
