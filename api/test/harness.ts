import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../src/app.js";
import { createBilling } from "../src/billing.js";
import { loadConfig, type Config } from "../src/config.js";
import { migrate, pgliteTransaction, type Db } from "../src/db.js";
import { createNotifier } from "../src/notify.js";
import { createPipeline } from "../src/pipeline.js";
import { createStore } from "../src/store.js";
import type { Llm, ModelCall } from "../src/llm.js";
import { TERMS_VERSION } from "../src/legal.js";

/** Shared test harness: real API, PGlite database, recorded mail and Telegram, and a fake model. No network. */

export const ORIGIN = "http://localhost:5173";

export const BASE_ENV = {
  JWT_SECRET: "x".repeat(40), DATABASE_URL: "postgres://u:p@localhost/db", ALLOWED_ORIGINS: "http://localhost:5173",
  INGEST_ENABLED: "false", GOOGLE_CLIENT_ID: "1.apps.googleusercontent.com", SUPPORT_EMAIL: "support@hirely.test",
};

export type Mail = { to: string; subject: string; text: string; attachments?: string[] };
export type TgCall = { method: string; body: string };

/** A model that records every call and answers with respond(call). Usage is fixed so cost is predictable. */
export function fakeLlm(respond: (call: ModelCall) => string = () => "{}", usage = { tokensIn: 1000, tokensOut: 300 }, readReply = "{}") {
  const calls: ModelCall[] = [];
  /** The short resume read at upload is kept apart, so tests that count feature calls are not disturbed by it. */
  const reads: ModelCall[] = [];
  const llm: Llm = {
    async complete(call) {
      if (call.system.startsWith("You read one resume")) { reads.push(call); return { text: readReply, tokensIn: 500, tokensOut: 100 }; }
      calls.push(call);
      return { text: respond(call), tokensIn: usage.tokensIn, tokensOut: usage.tokensOut };
    },
  };
  return { llm, calls, reads };
}

export async function startHarness(extraEnv: Record<string, string> = {}, opts: { llm?: Llm | null; telegram429?: number } = {}) {
  const cfg: Config = loadConfig({ ...BASE_ENV, ...extraEnv });
  const pg = new PGlite();
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) { return (await pg.query<T>(sql, params)).rows as T[]; },
    async exec(sql) { await pg.exec(sql); },
    close: () => pg.close(),
    transaction: (fn) => pgliteTransaction(pg, fn),
  };
  await migrate(db);
  const mails: Mail[] = [];
  const mailer = {
    enabled: true,
    async sendLoginCode() {},
    async send(to: string, subject: string, text: string, _html?: string, attachments?: { filename: string }[]) {
      mails.push({ to, subject, text, attachments: attachments?.map((a) => a.filename) });
    },
  };
  const tg: TgCall[] = [];
  /** Telegram answers 429 this many times before it accepts a message (tests the retry). */
  let tg429Left = opts.telegram429 ?? 0;
  /** Waits are recorded, not slept, so pacing can be checked without real delays. */
  const sleeps: number[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.telegram.org")) {
      tg.push({ method: url.split("/").pop() ?? "", body: typeof init?.body === "string" ? init.body : "[form]" });
      if (tg429Left > 0) {
        tg429Left--;
        return new Response(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests: retry after 2", parameters: { retry_after: 2 } }), { status: 429, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("razorpay.com")) {
      return new Response(JSON.stringify({ id: "order_test_1", current_start: 0, current_end: 0 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("network disabled in tests: " + url);
  }) as typeof fetch;
  const billing = createBilling(cfg, db, fakeFetch);
  const notifier = createNotifier(cfg, db, mailer, fakeFetch, { sleep: async (ms) => { sleeps.push(ms); } });
  const pipeline = createPipeline(cfg, db, billing, notifier);
  const llm = opts.llm === undefined ? null : opts.llm;
  const app = createApp({
    cfg, store: createStore(db), mailer, product: { db, billing, notifier, pipeline, llm },
    async verifyGoogle(credential) {
      // Test credential format: "cred:<email>:<name>". Only the harness accepts it.
      const [, email, name] = credential.split(":");
      return { sub: `g-${email}`, email, name: name ?? email };
    },
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** A browser: its own cookie jar, so several people can be signed in at once. */
  const browser = () => {
    let cookie = "";
    const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(withTerms(path, body));
      const res = await fetch(url + path, { method, headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie, ...headers }, body: payload });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await res.text();
      let parsed: any = null;
      if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
      return { status: res.status, body: parsed };
    };
    /** Uploads a text resume the way the browser does (multipart). */
    const upload = async (path: string, filename: string, content: string) => {
      const fd = new FormData();
      fd.append("file", new Blob([content], { type: "text/plain" }), filename);
      const res = await fetch(url + path, { method: "POST", headers: { Origin: ORIGIN, Cookie: cookie }, body: fd });
      const text = await res.text();
      let parsed: any = null;
      if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
      return { status: res.status, body: parsed };
    };
    return { send, upload, signIn: (email: string, name = "Test Person") => send("POST", "/api/auth/google", { credential: `cred:${email}:${name}` }) };
  };

  const h = {
    cfg, db, mails, tg, sleeps, llm, pipeline, notifier, billing, browser, url,
    /** Signs in a new browser as this email and returns it. */
    async user(email: string, name?: string) {
      const b = browser();
      const r = await b.signIn(email, name);
      if (r.status !== 200) throw new Error("sign-in failed: " + JSON.stringify(r.body));
      return { ...b, id: r.body.user.id as string, email };
    },
    async close() { server.close(); await pg.close(); },
  };
  return h;
}

export type Harness = Awaited<ReturnType<typeof startHarness>>;
export type Person = Awaited<ReturnType<Harness["user"]>>;

/** Sign-in needs the current Terms version. Tests add it, so each test can focus on what it checks. */
export function withTerms(path: string, body: unknown): unknown {
  if (/\/api\/auth\/(google|email\/verify)$/.test(path) && body && typeof body === "object") {
    return { acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true, ...(body as object) };
  }
  return body;
}

/** A complete, valid profile for tests. */
export const PROFILE = {
  roles: ["Data Analyst"], skills: ["SQL", "Excel", "Power BI"], locations: ["Chennai"], remoteOk: true, remotePref: "any",
  experienceYears: 2, headline: "Analyst", domain: "Data & Analytics", homeCountry: "IN", workCountries: ["IN"], lookingFor: "jobs",
  timezone: "Asia/Kolkata", maxAlertsPerDay: 5,
  // Finishing onboarding needs a mobile number (founder change, Dec 2026). Tests that save a profile give one.
  mobileNumber: "+919876543210", mobileConsent: true,
};

/** Adds a job row under a board source. countries/scope/job_type are given directly so tests control them. */
export async function addJob(db: Db, o: {
  title: string; location?: string; description?: string; countries?: string[]; scope?: string; jobType?: string; company?: string; remote?: boolean; postedAt?: boolean;
}) {
  const s = await db.query<{ id: string }>("insert into sources (kind, token, company) values ('greenhouse', 'acme', 'Acme') on conflict (kind, token) do update set company = 'Acme' returning id");
  const loc = o.location ?? "Chennai, India";
  const rows = await db.query<{ id: string }>(
    `insert into jobs (source_id, external_id, company, title, location, remote, countries, location_scope, job_type, url, description, posted_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'https://x.test/j', $10, ${o.postedAt === false ? "null" : "now()"}) returning id`,
    [s[0].id, `${o.title}|${loc}|${Math.random()}`, o.company ?? "Acme", o.title, loc, o.remote ?? false, o.countries ?? ["IN"], o.scope ?? "country",
      o.jobType ?? "job", o.description ?? "We need SQL, Excel and Power BI. 1-3 years experience. Chennai office."]);
  return rows[0].id;
}
