import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../src/app.js";
import { createBilling } from "../src/billing.js";
import { loadConfig } from "../src/config.js";
import { migrate, pgliteTransaction, type Db } from "../src/db.js";
import { createNotifier } from "../src/notify.js";
import { createPipeline } from "../src/pipeline.js";
import { buildResumeDocx } from "../src/resume-docx.js";
import { extractResumeText } from "../src/resume.js";
import { createStore } from "../src/store.js";
import { checkDocxZip } from "../src/zipcheck.js";
import { TERMS_VERSION } from "../src/legal.js";

const base = {
  JWT_SECRET: "x".repeat(40),
  DATABASE_URL: "postgres://u:p@localhost/db",
  ALLOWED_ORIGINS: "http://localhost:5173",
  INGEST_ENABLED: "false",
  GOOGLE_CLIENT_ID: "1.apps.googleusercontent.com",
};
const ORIGIN = "http://localhost:5173";
const TERMS = { acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true };

/** Google tokens used in these tests map to fixed accounts. */
const GOOGLE_USERS: Record<string, { sub: string; email: string; name: string }> = {
  "asha-credential-0000000000": { sub: "g-asha", email: "asha@example.com", name: "Asha Rao" },
  "other-credential-0000000000": { sub: "g-other", email: "asha@example.com", name: "Someone Else" },
  "boss-credential-000000000000": { sub: "g-boss", email: "boss@example.com", name: "The Owner" },
};

async function start(extraEnv: Record<string, string> = {}, wrapDb?: (db: Db) => Db) {
  const cfg = loadConfig({ ...base, ...extraEnv });
  const pg = new PGlite();
  const raw: Db = {
    async query<T>(sql: string, params?: unknown[]) { return (await pg.query<T>(sql, params)).rows as T[]; },
    async exec(sql) { await pg.exec(sql); },
    close: () => pg.close(),
    transaction: (fn) => pgliteTransaction(pg, fn),
  };
  await migrate(raw);
  const db = wrapDb ? wrapDb(raw) : raw;
  const sent: { to: string; code: string }[] = [];
  const mailer = { enabled: true, async sendLoginCode(to: string, code: string) { sent.push({ to, code }); }, async send() {} };
  const billing = createBilling(cfg, db);
  const notifier = createNotifier(cfg, db, mailer);
  const pipeline = createPipeline(cfg, db, billing, notifier);
  const app = createApp({
    cfg, store: createStore(db), mailer, product: { db, billing, notifier, pipeline, llm: null },
    async verifyGoogle(credential) {
      const u = GOOGLE_USERS[credential];
      if (!u) throw new Error("bad token");
      return u;
    },
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** One browser: keeps its own session cookie, like a real visitor. */
  const browser = () => {
    let cookie = "";
    const send = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
      const res = await fetch(url + path, {
        method,
        headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie, ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await res.text();
      let parsed: any = null;
      if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
      return { status: res.status, body: parsed, headers: res.headers };
    };
    return {
      send,
      get cookie() { return cookie; },
      signInGoogle: (credential: string) => send("POST", "/api/auth/google", { credential, ...TERMS }),
      upload: async (name: string, content: Buffer | string, type: string) => {
        const form = new FormData();
        form.append("file", new Blob([content as BlobPart], { type }), name);
        const res = await fetch(url + "/api/profile/resume", { method: "POST", headers: { Origin: ORIGIN, Cookie: cookie }, body: form });
        return { status: res.status, body: (await res.json()) as any };
      },
    };
  };

  return { cfg, db, sent, billing, url, browser, close: async () => { server.close(); await pg.close(); } };
}
type Harness = Awaited<ReturnType<typeof start>>;

/** A zip with only a central directory: enough for checkDocxZip, which never reads file data. */
function fakeZip(entries: { uncompressed: number }[]): Buffer {
  const cen = entries.map((e) => {
    const h = Buffer.alloc(47);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt32LE(e.uncompressed, 24);
    h.writeUInt16LE(1, 28); // file name length
    h.write("a", 46);
    return h;
  });
  const cenBuf = Buffer.concat(cen);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenBuf.length, 12);
  eocd.writeUInt32LE(0, 16);
  return Buffer.concat([cenBuf, eocd]);
}

/** A PDF whose page tree says it has `pages` pages. Readers rebuild the missing cross-reference table. */
function fakePdf(pages: number): Buffer {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ")}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i++) objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
  let out = "%PDF-1.4\n";
  objs.forEach((o, i) => { out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  out += `trailer\n<< /Root 1 0 R /Size ${objs.length + 1} >>\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const RESUME_TEXT = [
  "Asha Rao",
  "asha@example.com | Chennai",
  "SUMMARY",
  "Data analyst with two years of work building dashboards in Power BI and SQL for retail reporting teams.",
  "EXPERIENCE",
  "Data Analyst, Example Retail, 2023 - Present",
  "Built weekly sales dashboards used by 40 store managers.",
].join("\n");

// ---------- 1. mock payments in production ----------
test("production mock payments: only ADMIN_EMAILS can buy; everyone else gets billing off", async () => {
  const t = await start({ NODE_ENV: "production", ALLOW_MOCK_PAYMENTS: "true", ADMIN_EMAILS: "boss@example.com" });
  const asha = t.browser();
  const boss = t.browser();
  try {
    const cfg = await fetch(t.url + "/api/public/config").then((r) => r.json()) as { billingMode: string };
    assert.equal(cfg.billingMode, "off", "public config must not offer mock purchases");

    assert.equal((await asha.signInGoogle("asha-credential-0000000000")).status, 200);
    const co = await asha.send("POST", "/api/billing/checkout", { plan: "basic" });
    assert.equal(co.status, 409);
    assert.equal(co.body.error, "billing_off");
    const conf = await asha.send("POST", "/api/billing/confirm", { ref: "mock_made_up" });
    assert.equal(conf.status, 409);
    assert.equal(conf.body.error, "billing_off");
    assert.equal((await asha.send("GET", "/api/account")).body.testPayments, false);

    assert.equal((await boss.signInGoogle("boss-credential-000000000000")).status, 200);
    assert.equal((await boss.send("GET", "/api/account")).body.testPayments, true);
    const bco = await boss.send("POST", "/api/billing/checkout", { plan: "basic" });
    assert.equal(bco.status, 200);
    assert.equal(bco.body.mode, "mock");
    const done = await boss.send("POST", "/api/billing/confirm", { ref: bco.body.ref });
    assert.equal(done.status, 200);
  } finally {
    await t.close();
  }
});

test("production testers: can buy in mock mode, get no admin rights, and unlisted people still cannot buy", async () => {
  const t = await start({ NODE_ENV: "production", ALLOW_MOCK_PAYMENTS: "true", ADMIN_EMAILS: "boss@example.com", TESTER_EMAILS: " Asha@Example.com " });
  const unlisted = await start({ NODE_ENV: "production", ALLOW_MOCK_PAYMENTS: "true", ADMIN_EMAILS: "boss@example.com", TESTER_EMAILS: "someone-else@example.com" });
  const real = await start({ NODE_ENV: "production", ALLOW_MOCK_PAYMENTS: "false", TESTER_EMAILS: "asha@example.com" });
  try {
    const tester = t.browser();
    assert.equal((await tester.signInGoogle("asha-credential-0000000000")).status, 200);
    assert.equal((await tester.send("GET", "/api/account")).body.testPayments, true);
    const co = await tester.send("POST", "/api/billing/checkout", { plan: "basic" });
    assert.equal(co.body.mode, "mock");
    assert.equal((await tester.send("POST", "/api/billing/confirm", { ref: co.body.ref })).status, 200);
    assert.equal((await tester.send("GET", "/api/admin/overview")).status, 403, "a tester is not an admin");
    assert.equal((await tester.send("GET", "/api/admin/users")).status, 403);

    for (const server of [unlisted, real]) {
      const other = server.browser();
      assert.equal((await other.signInGoogle("asha-credential-0000000000")).status, 200);
      assert.equal((await other.send("GET", "/api/account")).body.testPayments, false);
      assert.equal((await other.send("POST", "/api/billing/checkout", { plan: "basic" })).status, 409);
    }
  } finally {
    await t.close();
    await unlisted.close();
    await real.close();
  }
});

// ---------- 3. resume upload abuse ----------
test("docx: zip central directory limits (entries and total uncompressed size)", async () => {
  const real = await buildResumeDocx(RESUME_TEXT);
  assert.doesNotThrow(() => checkDocxZip(Buffer.from(real)));
  assert.throws(() => checkDocxZip(fakeZip(Array.from({ length: 501 }, () => ({ uncompressed: 1 })))), /docx_too_complex/);
  assert.doesNotThrow(() => checkDocxZip(fakeZip(Array.from({ length: 500 }, () => ({ uncompressed: 1 })))));
  assert.throws(() => checkDocxZip(fakeZip([{ uncompressed: 15 * 1024 * 1024 }, { uncompressed: 6 * 1024 * 1024 }])), /docx_too_large/);
  // A zip bomb is refused before any parser runs.
  await assert.rejects(extractResumeText(fakeZip([{ uncompressed: 21 * 1024 * 1024 }]), "cv.docx"), /docx_too_large/);
});

test("resume extraction runs in a worker: real docx and pdf work, a timeout is enforced, long pdfs are refused", async () => {
  const docx = Buffer.from(await buildResumeDocx(RESUME_TEXT));
  const text = await extractResumeText(docx, "cv.docx");
  assert.match(text, /Asha Rao/);
  await assert.rejects(extractResumeText(docx, "cv.docx", { timeoutMs: 1 }), /extract_timeout/);
  await assert.rejects(extractResumeText(fakePdf(41), "cv.pdf"), /pdf_too_long/);
});

test("resume uploads: five a day per person, the sixth is refused", async () => {
  const t = await start();
  const asha = t.browser();
  try {
    assert.equal((await asha.signInGoogle("asha-credential-0000000000")).status, 200);
    const file = RESUME_TEXT + "\n" + "More detail about projects and education, padded so the text is long enough to read.";
    for (let i = 0; i < 5; i++) assert.equal((await asha.upload("cv.txt", file, "text/plain")).status, 200);
    const sixth = await asha.upload("cv.txt", file, "text/plain");
    assert.equal(sixth.status, 429);
    assert.equal(sixth.body.error, "upload_limit");
  } finally {
    await t.close();
  }
});

// ---------- 4. email codes ----------
test("email codes: wrong guesses across codes lock the address (5 per 10 minutes), counted atomically", async () => {
  const t = await start();
  const s = t.browser();
  const verify = (code: string) => s.send("POST", "/api/auth/email/verify", { email: "guess@example.com", code, ...TERMS });
  try {
    await s.send("POST", "/api/auth/email/start", { email: "guess@example.com" });
    const first = t.sent[0].code;
    const wrong1 = first === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) assert.equal((await verify(wrong1)).status, 401);
    await s.send("POST", "/api/auth/email/start", { email: "guess@example.com" }); // a second code
    const second = t.sent[1].code;
    const wrong2 = second === "000000" ? "111111" : "000000";
    assert.equal((await verify(wrong2)).status, 401);
    assert.equal((await verify(wrong2)).status, 401); // 5 attempts so far across both codes
    const locked = await verify(second); // the right code, but the address is now locked
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error, "too_many_attempts");
  } finally {
    await t.close();
  }
});

test("email codes: parallel guesses are all counted, so none can slip past the limit", async () => {
  const t = await start();
  const s = t.browser();
  try {
    await s.send("POST", "/api/auth/email/start", { email: "parallel@example.com" });
    const code = t.sent[0].code;
    const wrong = code === "000000" ? "111111" : "000000";
    const results = await Promise.all(Array.from({ length: 8 }, () => fetch(t.url + "/api/auth/email/verify", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ email: "parallel@example.com", code: wrong, ...TERMS }),
    }).then((r) => r.status)));
    assert.ok(results.every((x) => x === 401 || x === 429), "every wrong guess is refused");
    const [row] = await t.db.query<{ attempts: number }>("select attempts from email_challenges where email = 'parallel@example.com'");
    assert.equal(row.attempts, 8, "each guess was counted once");
    assert.equal((await fetch(t.url + "/api/auth/email/verify", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ email: "parallel@example.com", code, ...TERMS }),
    })).status, 429, "the right code no longer works after the limit");
  } finally {
    await t.close();
  }
});

test("email codes: a daily cap on codes sent, across all addresses", async () => {
  const t = await start({ EMAIL_CODES_PER_DAY: "2" });
  const s = t.browser();
  try {
    assert.equal((await s.send("POST", "/api/auth/email/start", { email: "a1@example.com" })).status, 200);
    assert.equal((await s.send("POST", "/api/auth/email/start", { email: "a2@example.com" })).status, 200);
    const capped = await s.send("POST", "/api/auth/email/start", { email: "a3@example.com" });
    assert.equal(capped.status, 503);
    assert.equal(capped.body.error, "email_codes_full");
    assert.equal(t.sent.length, 2, "no code was sent past the cap");
  } finally {
    await t.close();
  }
});

// ---------- 5. Google account linking ----------
test("google: an email already linked to another Google account is refused with 409; an unlinked email is linked", async () => {
  const t = await start();
  const s = t.browser();
  try {
    await s.send("POST", "/api/auth/email/start", { email: "asha@example.com" });
    assert.equal((await s.send("POST", "/api/auth/email/verify", { email: "asha@example.com", code: t.sent[0].code, ...TERMS })).status, 200);

    const linked = await t.browser().signInGoogle("asha-credential-0000000000");
    assert.equal(linked.status, 200, "an email account with no Google id may be linked");

    const other = await t.browser().signInGoogle("other-credential-0000000000");
    assert.equal(other.status, 409);
    assert.equal(other.body.error, "google_account_conflict");
    assert.match(other.body.message, /different Google account/);
  } finally {
    await t.close();
  }
});

// ---------- 6. payment webhook retry ----------
test("payment webhook: a failure while handling is not remembered, so the retry is processed", async () => {
  let failOnce = true;
  const t = await start({ RAZORPAY_KEY_ID: "rzp_test_1", RAZORPAY_KEY_SECRET: "secret", RAZORPAY_WEBHOOK_SECRET: "whsec_test_123" }, (db) => ({
    query: async (sql, params) => {
      if (failOnce && sql.includes("set status = 'active'")) { failOnce = false; throw new Error("simulated database failure"); }
      return db.query(sql, params);
    },
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  }));
  try {
    const [user] = await t.db.query<{ id: string }>("insert into users (email, name) values ('pay@example.com', 'Pay') returning id");
    await t.db.query("insert into subscriptions (user_id, plan, provider, provider_ref, status) values ($1, 'plus', 'razorpay_subscription', 'sub_RETRY1', 'created')", [user.id]);
    const body = Buffer.from(JSON.stringify({
      event: "subscription.activated",
      payload: { subscription: { entity: { id: "sub_RETRY1", current_start: 1900000000, current_end: 1902592000 } } },
    }));
    const sig = createHmac("sha256", "whsec_test_123").update(body).digest("hex");

    await assert.rejects(t.billing.handleWebhook(body, sig, "evt_retry_1"), /simulated database failure/);
    const seen = await t.db.query("select id from webhook_events where id = 'evt_retry_1'");
    assert.equal(seen.length, 0, "the failed event must not be marked as processed");

    assert.equal(await t.billing.handleWebhook(body, sig, "evt_retry_1"), true);
    const [sub] = await t.db.query<{ status: string }>("select status from subscriptions where provider_ref = 'sub_RETRY1'");
    assert.equal(sub.status, "active");
    const again = await t.db.query("select id from webhook_events where id = 'evt_retry_1'");
    assert.equal(again.length, 1, "a successful event is remembered, so replays do nothing");
  } finally {
    await t.close();
  }
});

// ---------- 9. sessions ----------
test("sessions: logout ends every session of the account, and old tokens are refused", async () => {
  const t = await start();
  const laptop = t.browser();
  const phone = t.browser();
  try {
    assert.equal((await laptop.signInGoogle("asha-credential-0000000000")).status, 200);
    assert.equal((await phone.signInGoogle("asha-credential-0000000000")).status, 200);
    const laptopCookie = laptop.cookie;
    assert.equal((await fetch(t.url + "/api/auth/me", { headers: { Cookie: laptopCookie } })).status, 200);

    assert.equal((await phone.send("POST", "/api/auth/logout")).status, 204);
    assert.equal((await fetch(t.url + "/api/auth/me", { headers: { Cookie: laptopCookie } })).status, 401, "other device is signed out too");
    assert.equal((await fetch(t.url + "/api/account", { headers: { Cookie: laptopCookie } })).status, 401);

    assert.equal((await t.browser().signInGoogle("asha-credential-0000000000")).status, 200, "signing in again works");
  } finally {
    await t.close();
  }
});

// ---------- 10. data export ----------
test("data export: JSON of the signed-in person's own data; signed-out requests are refused", async () => {
  const t = await start();
  const asha = t.browser();
  const other = t.browser();
  try {
    assert.equal((await asha.send("GET", "/api/account/export")).status, 401);
    assert.equal((await asha.signInGoogle("asha-credential-0000000000")).status, 200);
    assert.equal((await other.signInGoogle("boss-credential-000000000000")).status, 200);
    const [ashaRow] = await t.db.query<{ id: string }>("select id from users where email = 'asha@example.com'");
    await t.db.query("insert into payments (user_id, provider_payment_id, amount_paise, status) values ($1, 'pay_asha_1', 9900, 'captured')", [ashaRow.id]);

    const res = await asha.send("GET", "/api/account/export");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment/);
    for (const key of ["account", "profile", "matches", "payments", "notifications", "tailoredResumes"]) assert.ok(key in res.body, key);
    assert.equal(res.body.account.email, "asha@example.com");
    assert.deepEqual(res.body.payments.map((p: { paymentId: string }) => p.paymentId), ["pay_asha_1"]);

    const bossExport = await other.send("GET", "/api/account/export");
    assert.deepEqual(bossExport.body.payments, [], "another person's payments are not included");
  } finally {
    await t.close();
  }
});

// ---------- 11. payment records survive account deletion, without personal data ----------
test("account deletion keeps the payment record (amount, date, id) but removes the link to the person", async () => {
  const t = await start();
  const asha = t.browser();
  try {
    assert.equal((await asha.signInGoogle("asha-credential-0000000000")).status, 200);
    const [u] = await t.db.query<{ id: string }>("select id from users where email = 'asha@example.com'");
    await t.db.query("insert into payments (user_id, provider_payment_id, amount_paise, status) values ($1, 'pay_keep_1', 19900, 'captured')", [u.id]);
    assert.equal((await asha.send("DELETE", "/api/account")).status, 204);
    const [kept] = await t.db.query<{ user_id: string | null; amount_paise: number; provider_payment_id: string }>(
      "select user_id, amount_paise, provider_payment_id from payments where provider_payment_id = 'pay_keep_1'");
    assert.equal(kept.user_id, null);
    assert.equal(kept.amount_paise, 19900);
    assert.equal(kept.provider_payment_id, "pay_keep_1");
  } finally {
    await t.close();
  }
});

// ---------- 12. terms acceptance ----------
test("sign-in needs the current Terms version, and the acceptance is recorded with its time", async () => {
  const t = await start();
  const asha = t.browser();
  try {
    const refused = await fetch(t.url + "/api/auth/google", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ credential: "asha-credential-0000000000" }),
    });
    assert.equal(refused.status, 400);
    assert.equal(((await refused.json()) as { error: string }).error, "terms_required");

    const oldVersion = await asha.send("POST", "/api/auth/google", { credential: "asha-credential-0000000000", acceptedTerms: true, termsVersion: "2020-01-01" });
    assert.equal(oldVersion.status, 400);

    assert.equal((await asha.signInGoogle("asha-credential-0000000000")).status, 200);
    const [row] = await t.db.query<{ terms_version: string; terms_accepted_at: Date }>("select terms_version, terms_accepted_at from users where email = 'asha@example.com'");
    assert.equal(row.terms_version, TERMS_VERSION);
    assert.ok(row.terms_accepted_at instanceof Date || typeof row.terms_accepted_at === "string");
  } finally {
    await t.close();
  }
});
