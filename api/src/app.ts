import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import type { Config } from "./config.js";
import type { Mailer } from "./mailer.js";
import { GoogleAccountConflict, type Profile, type Store, type User } from "./store.js";
import { mountProduct, type ProductDeps } from "./routes.js";
import { mountLaunch, publicPageCounter, recordSignup } from "./launch/routes.js";
import { recordServerError, requestLogger } from "./launch/observe.js";
import { optedOutByBrowser } from "./launch/analytics.js";
import { TERMS_VERSION } from "./legal.js";
import { mountTelemetry } from "./telemetry-routes.js";
import { recentFailures, recordSignIn } from "./telemetry.js";

export const COOKIE = "hirely_session";
const SESSION_DAYS = 30;
const CODE_TTL_MIN = 10;
const MAX_CODES_PER_WINDOW = 3; // codes per email per 10 minutes
const MAX_ATTEMPTS_PER_CODE = 5;
const MAX_ATTEMPTS_PER_EMAIL = 5; // guesses across all codes for one email per 10 minutes
/** Brute-force lockout: failed sign-ins in a 15 minute window. Per email, and per address (a shared network gets more room). */
export const LOCKOUT_WINDOW_MIN = 15;
export const LOCKOUT_PER_EMAIL = 10;
export const LOCKOUT_PER_IP = 30;
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CONFLICT_MESSAGE = "This email is already linked to a different Google account. Sign in with the Google account you used before, or contact us for help.";

export type Deps = {
  cfg: Config;
  store: Store;
  mailer: Mailer;
  /** Verifies a Google ID token and returns the verified profile, or throws. Injected so tests need no network. */
  verifyGoogle: (credential: string) => Promise<Profile>;
  /** Billing, matching, alerts. Optional so the login tests can run without them. */
  product?: Omit<ProductDeps, "cfg" | "emailLogin" | "mailer">;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Sign-in requires the person to accept the current Terms and Privacy Policy version. */
const termsOk = (b: { acceptedTerms?: unknown; termsVersion?: unknown }) => b.acceptedTerms === true && b.termsVersion === TERMS_VERSION;
/** Sign-in also needs the person to confirm they are 18 or older (checkbox on the sign-in screen). */
const ageOk = (b: { confirmedAge18?: unknown }) => b.confirmedAge18 === true;

export function createApp({ cfg, store, mailer, verifyGoogle, product }: Deps) {
  // Admin comes only from ADMIN_EMAILS on the server (the owner). The old database flag grants nothing.
  const isAdmin = (u: User) => cfg.adminEmails.includes(u.email.toLowerCase());
  const publicUser = (u: User) => ({ id: u.id, name: u.name, email: u.email, picture: u.picture, isAdmin: isAdmin(u) });
  const app = express();
  app.disable("x-powered-by");
  if (cfg.production) app.set("trust proxy", 1); // behind nginx: use the real client IP for rate limits
  app.use(requestLogger()); // X-Request-Id on every response, one JSON log line per request (no bodies, no query strings)
  app.use(helmet());
  // Webhook signatures are checked against the exact bytes received, so those routes get the raw body.
  app.use("/api/webhooks", express.raw({ type: "*/*", limit: "1mb" }));
  // Browser error reports are capped at 4 KB. This runs before the general parser, which then skips the request.
  app.use("/api/client-errors", express.json({ limit: "4kb" }));
  // Telemetry batches are at most 20 small events, so 4 KB is plenty.
  app.use("/api/t", express.json({ limit: "4kb" }));
  app.use(express.json({ limit: "64kb" }));
  app.use(cookieParser());
  // API answers are personal (account, matches, receipts): never cached by a browser or proxy.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    next();
  });

  // The admin site (ADMIN_HOST). Admin API routes answer only for that Host name; anywhere else they are a plain 404,
  // so the main site does not reveal them. Admin also still needs an ADMIN_EMAILS session (requireAdmin).
  // Session cookies have no Domain attribute, so they stay on the host that set them.
  if (cfg.adminHost) {
    app.use("/api/admin", (req, res, next) => {
      if (req.hostname.toLowerCase() === cfg.adminHost) { next(); return; }
      res.status(404).json({ error: "not_found" });
    });
  }

  // Strict origin check for state-changing requests. Rules, in order:
  //   1. Fetch Metadata that says cross-site is refused, whatever the Origin says.
  //   2. An Origin header must be one of our own web apps (ALLOWED_ORIGINS).
  //   3. A request that carries the session cookie must name its Origin. Browsers send Origin on every cross-site
  //      and every POST, so only a non-browser client without a session can omit it.
  const originGuard = (req: Request, res: Response, next: NextFunction) => {
    if (req.get("sec-fetch-site") === "cross-site") { res.status(403).json({ error: "origin_not_allowed" }); return; }
    const origin = req.get("origin");
    if (origin) {
      if (!cfg.allowedOrigins.includes(origin)) { res.status(403).json({ error: "origin_not_allowed" }); return; }
      next();
      return;
    }
    if (UNSAFE_METHODS.has(req.method) && req.cookies?.[COOKIE]) { res.status(403).json({ error: "origin_required" }); return; }
    next();
  };

  const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

  const cookieOptions = {
    httpOnly: true,         // JavaScript cannot read it, so XSS cannot steal it
    secure: cfg.production, // HTTPS only in production
    sameSite: "lax" as const,
    path: "/",
  };

  // The token carries the account session version (sv). Logout bumps the version, so older tokens stop working.
  const startSession = (res: Response, user: User) => {
    const token = jwt.sign({ sub: user.id, sv: user.sessionVersion }, cfg.jwtSecret, { expiresIn: `${SESSION_DAYS}d`, issuer: "hirely" });
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
  };

  /** The signed-in user, or undefined for a missing, expired, tampered or revoked session. */
  const sessionUser = async (req: Request): Promise<User | undefined> => {
    const token = req.cookies?.[COOKIE] as string | undefined;
    if (!token) return undefined;
    try {
      const { sub, sv } = jwt.verify(token, cfg.jwtSecret, { issuer: "hirely" }) as { sub: string; sv?: number };
      const user = await store.get(sub);
      if (user && sv === user.sessionVersion) return user;
    } catch { /* expired or tampered */ }
    return undefined;
  };

  const db = product?.db;

  /** Security log entry for one sign-in attempt. Skipped without a database (login-only tests). Never throws. */
  const signInLog = async (req: Request, o: { outcome: "success" | "failure"; method: "google" | "email"; reason?: string; userId?: string; email?: string }) => {
    if (!db) return;
    await recordSignIn(db, cfg.jwtSecret, { ...o, ip: req.ip ?? null, userAgent: req.get("user-agent") });
  };
  /** A successful sign-in: logged, and the 18+ confirmation is stored with its time (kept once). */
  const signedIn = async (req: Request, user: User, method: "google" | "email") => {
    await signInLog(req, { outcome: "success", method, userId: user.id, email: user.email });
    if (db) await db.query("update users set age_confirmed_at = coalesce(age_confirmed_at, now()) where id = $1", [user.id]);
  };
  /** Too many failed sign-ins for this email or from this address in the last 15 minutes. Google sign-in has no email yet, so only the address counts there. */
  const lockedOut = async (req: Request, email?: string) => {
    if (!db) return false;
    const f = await recentFailures(db, cfg.jwtSecret, { email, ip: req.ip ?? null }, LOCKOUT_WINDOW_MIN);
    return f.byEmail >= LOCKOUT_PER_EMAIL || f.byIp >= LOCKOUT_PER_IP;
  };

  // Sign-up is an analytics event: it is skipped when the browser sends Do Not Track or Sec-GPC.
  const onNewAccount = (userId: string, req: Request) => {
    if (db && !optedOutByBrowser({ dnt: req.get("dnt"), gpc: req.get("sec-gpc") })) void recordSignup(db, userId);
  };

  const hashCode = (email: string, code: string) =>
    createHmac("sha256", cfg.jwtSecret).update(`${email}:${code}`).digest("hex");

  // ---- Google ----
  app.post("/api/auth/google", limiter, originGuard, async (req, res) => {
    if (!cfg.googleClientId) { res.status(503).json({ error: "google_login_disabled" }); return; }
    const body = (req.body ?? {}) as { credential?: unknown; acceptedTerms?: unknown; termsVersion?: unknown; confirmedAge18?: unknown };
    const credential = body.credential;
    if (typeof credential !== "string" || credential.length < 20 || credential.length > 4096) {
      res.status(400).json({ error: "bad_request" });
      return;
    }
    if (!termsOk(body)) { res.status(400).json({ error: "terms_required" }); return; }
    if (!ageOk(body)) { res.status(400).json({ error: "age_confirmation_required" }); return; }
    if (await lockedOut(req)) { res.status(429).json({ error: "too_many_failed_signins" }); return; }
    let profile: Profile;
    try {
      profile = await verifyGoogle(credential);
    } catch {
      await signInLog(req, { outcome: "failure", method: "google", reason: "invalid_token" });
      res.status(401).json({ error: "invalid_google_token" });
      return;
    }
    let user: User;
    try {
      user = await store.upsertFromGoogle(profile, TERMS_VERSION);
    } catch (e) {
      if (e instanceof GoogleAccountConflict) {
        await signInLog(req, { outcome: "failure", method: "google", reason: "account_conflict", email: profile.email });
        res.status(409).json({ error: "google_account_conflict", message: CONFLICT_MESSAGE });
        return;
      }
      throw e;
    }
    startSession(res, user);
    await signedIn(req, user, "google");
    onNewAccount(user.id, req);
    res.json({ user: publicUser(user) });
  });

  // ---- Email code: step 1, send ----
  app.post("/api/auth/email/start", limiter, originGuard, async (req, res) => {
    const raw = (req.body as { email?: unknown })?.email;
    const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email) || email.length > 254) { res.status(400).json({ error: "invalid_email" }); return; }

    if ((await store.recentChallengeCount(email, CODE_TTL_MIN)) >= MAX_CODES_PER_WINDOW) {
      res.status(429).json({ error: "too_many_codes" });
      return;
    }
    if (!mailer.enabled) { res.status(503).json({ error: "email_login_disabled" }); return; }
    // Global daily cap on codes sent, so a flood of requests cannot run up the mail bill.
    if ((await store.codesSentSince(24)) >= cfg.emailCodesPerDay) { res.status(503).json({ error: "email_codes_full" }); return; }
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await store.createChallenge(email, hashCode(email, code), CODE_TTL_MIN);
    try {
      await mailer.sendLoginCode(email, code);
    } catch (e) {
      console.error("email send failed:", (e as Error).message); // the error text has no address or code in it
      res.status(502).json({ error: "email_failed" });
      return;
    }
    res.json({ ok: true }); // identical response whether or not the account exists
  });

  // ---- Email code: step 2, verify ----
  app.post("/api/auth/email/verify", limiter, originGuard, async (req, res) => {
    const { email: rawEmail, code, acceptedTerms, termsVersion, confirmedAge18 } = (req.body ?? {}) as { email?: unknown; code?: unknown; acceptedTerms?: unknown; termsVersion?: unknown; confirmedAge18?: unknown };
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email) || typeof code !== "string" || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: "bad_request" });
      return;
    }
    if (!termsOk({ acceptedTerms, termsVersion })) { res.status(400).json({ error: "terms_required" }); return; }
    if (!ageOk({ confirmedAge18 })) { res.status(400).json({ error: "age_confirmation_required" }); return; }
    if (await lockedOut(req, email)) { res.status(429).json({ error: "too_many_failed_signins" }); return; }

    // Count the attempt first, atomically, then compare. Parallel guesses cannot all pass the limit.
    const ch = await store.claimAttempt(email);
    if ((await store.attemptsSince(email, CODE_TTL_MIN)) > MAX_ATTEMPTS_PER_EMAIL) {
      await signInLog(req, { outcome: "failure", method: "email", reason: "too_many_attempts", email });
      res.status(429).json({ error: "too_many_attempts" });
      return;
    }
    if (!ch || ch.attempts > MAX_ATTEMPTS_PER_CODE) {
      await signInLog(req, { outcome: "failure", method: "email", reason: "invalid_code", email });
      res.status(401).json({ error: "invalid_code" });
      return;
    }

    const given = Buffer.from(hashCode(email, code), "hex");
    const stored = Buffer.from(ch.codeHash, "hex");
    if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
      await signInLog(req, { outcome: "failure", method: "email", reason: "invalid_code", email });
      res.status(401).json({ error: "invalid_code" });
      return;
    }
    await store.consumeChallenge(ch.id); // single use
    const user = await store.upsertFromEmail(email, TERMS_VERSION);
    startSession(res, user);
    await signedIn(req, user, "email");
    onNewAccount(user.id, req);
    res.json({ user: publicUser(user) });
  });

  app.get("/api/auth/me", async (req, res) => {
    const user = await sessionUser(req);
    if (user) { res.json({ user: publicUser(user) }); return; }
    res.clearCookie(COOKIE, cookieOptions);
    res.status(401).json({ error: "unauthenticated" });
  });

  /** Logout ends every session for this account (the session version is bumped), not only this browser. */
  app.post("/api/auth/logout", originGuard, async (req, res) => {
    const user = await sessionUser(req);
    if (user) await store.bumpSession(user.id);
    res.clearCookie(COOKIE, cookieOptions);
    res.status(204).end();
  });

  /** Loads the signed-in user onto the request, or answers 401. */
  const requireUser = async (req: Request, res: Response, next: NextFunction) => {
    const user = await sessionUser(req);
    if (user) { (req as Request & { user: unknown }).user = publicUser(user); next(); return; }
    res.status(401).json({ error: "unauthenticated" });
  };

  if (product) {
    app.use("/api/public/config", publicPageCounter(product.db));
    mountProduct(app, { ...product, cfg, emailLogin: mailer.enabled, mailer }, { requireUser, originGuard, limiter });
    mountTelemetry(app, {
      cfg, db: product.db, requireUser, originGuard,
      currentUser: async (req) => { const u = await sessionUser(req); return u ? { id: u.id, email: u.email, isAdmin: isAdmin(u) } : undefined; },
    });
    mountLaunch(app, {
      cfg, db: product.db, requireUser, originGuard,
      currentUser: async (req) => { const u = await sessionUser(req); return u ? { id: u.id, email: u.email, isAdmin: isAdmin(u) } : undefined; },
    }, { requireUser, originGuard });
  } else {
    // Without the product layer (login tests), health still answers so uptime checks work.
    app.get("/api/health", async (_req, res) => { res.json({ ok: true, db: "none" }); });
  }

  // Express 5 forwards async errors here, so a DB hiccup returns 500 instead of hanging. Malformed or oversized
  // bodies keep their 4xx status. The error is logged with the request id, scrubbed, and kept in error_events.
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    void recordServerError(db, err, res.locals.requestId as string | undefined, req.route?.path ? String(req.route.path) : "(unmatched)", status);
    if (status !== 500) { res.status(status).json({ error: err.type === "entity.too.large" ? "payload_too_large" : "bad_request" }); return; }
    res.status(500).json({ error: "server_error" });
  });

  return app;
}
