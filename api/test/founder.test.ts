import { test } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { startHarness, PROFILE } from "./harness.js";
import { normaliseMobile } from "../src/mobile.js";
import { couponBatchInput, COUPON_DEFAULTS } from "../src/launch/licences.js";
import { loadConfig, normaliseHost } from "../src/config.js";
import { TERMS_VERSION } from "../src/legal.js";

const ADMIN = "boss@hirely.test";
const MOBILE = "+91 98765-43210";
const MOBILE_E164 = "+919876543210";

// ---------- helpers ----------

type Raw = { status: number; headers: Record<string, string | string[] | undefined>; body: any };

/** A request with an explicit Host header (fetch cannot set Host, so this uses node:http). */
function raw(url: string, host: string, method: string, path: string, o: { cookie?: string; body?: unknown; origin?: string } = {}): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = o.body === undefined ? undefined : JSON.stringify(o.body);
    const headers: Record<string, string> = { host };
    if (payload !== undefined) { headers["content-type"] = "application/json"; headers["content-length"] = String(Buffer.byteLength(payload)); }
    if (o.cookie) headers.cookie = o.cookie;
    if (o.origin) headers.origin = o.origin;
    const req = httpRequest({ hostname: u.hostname, port: u.port, path, method, headers }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => { data += c; });
      res.on("end", () => {
        let body: unknown = data;
        try { body = data ? JSON.parse(data) : null; } catch { /* keep the text */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers as Raw["headers"], body });
      });
    });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/** Signs in through the given host name and returns the session cookie and the Set-Cookie header. */
async function signIn(url: string, host: string, email: string) {
  const r = await raw(url, host, "POST", "/api/auth/google", { body: { credential: `cred:${email}:Test Person`, acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true } });
  assert.equal(r.status, 200, `sign-in on ${host}: ${JSON.stringify(r.body)}`);
  const setCookie = String(r.headers["set-cookie"] ?? "");
  return { cookie: setCookie.split(";")[0], setCookie };
}

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

// ---------- mobile number ----------

test("mobile: normalised to international form, and anything else is refused", () => {
  assert.equal(normaliseMobile(MOBILE), MOBILE_E164);
  assert.equal(normaliseMobile("+1 (415) 555-2671"), "+14155552671");
  assert.equal(normaliseMobile("9876543210"), null, "no + and country code: refused");
  assert.equal(normaliseMobile("+0123456789"), null, "country code cannot start with 0");
  assert.equal(normaliseMobile("+91 98765"), null, "too short");
  assert.equal(normaliseMobile("+91 98765 43210 99999 1"), null, "too long");
  assert.equal(normaliseMobile("+91abc3210987"), null, "letters are refused");
  assert.equal(normaliseMobile(12345), null, "not text");
});

test("mobile: required to finish onboarding, consent needed, editable, exported, and deleted with the account", async () => {
  const h = await startHarness({ ALLOW_MOCK_PAYMENTS: "true", ADMIN_EMAILS: ADMIN });
  try {
    const p = await h.user("mobile@example.com", "Mobile Person");
    const body = { ...PROFILE, mobileNumber: undefined, mobileConsent: undefined }; // no number yet

    assert.equal((await p.send("PUT", "/api/profile", body)).body.error, "mobile_required", "onboarding is not finished without a number");
    assert.equal((await p.send("PUT", "/api/profile", { ...body, mobileNumber: "12345" })).body.error, "invalid_mobile");
    assert.equal((await p.send("PUT", "/api/profile", { ...body, mobileNumber: MOBILE })).body.error, "mobile_consent_required", "a new number needs the consent tick");

    const saved = await p.send("PUT", "/api/profile", { ...body, mobileNumber: MOBILE, mobileConsent: true });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.profile.mobileNumber, MOBILE_E164, "stored once, in international form");
    const firstConsent = saved.body.profile.mobileConsentAt;
    assert.ok(firstConsent, "consent time recorded");

    // Saving the same number again keeps the first consent time and needs no new tick.
    const again = await p.send("PUT", "/api/profile", { ...body, mobileNumber: MOBILE_E164 });
    assert.equal(again.status, 200);
    assert.equal(again.body.profile.mobileConsentAt, firstConsent);

    // Editing to a new number asks for consent again and records a new time.
    const changed = await p.send("PUT", "/api/profile", { ...body, mobileNumber: "+14155552671", mobileConsent: true });
    assert.equal(changed.body.profile.mobileNumber, "+14155552671");

    // The export carries the number and its consent time.
    const exp = await p.send("GET", "/api/account/export");
    assert.equal(exp.body.profile.mobile_number, "+14155552671");
    assert.ok(exp.body.profile.mobile_consent_at);

    // The admin sees it on the users list.
    const boss = await h.user(ADMIN, "Boss");
    const users = (await boss.send("GET", "/api/admin/users")).body.users as { email: string; mobileNumber: string | null }[];
    assert.equal(users.find((u) => u.email === "mobile@example.com")?.mobileNumber, "+14155552671");

    // Deleting the account removes the profile row and the number with it.
    assert.equal((await p.send("DELETE", "/api/account")).status, 204);
    const left = await h.db.query("select count(*)::int as n from profiles where mobile_number is not null");
    assert.equal((left[0] as { n: number }).n, 0, "no number left in the database");
    const users2 = await h.db.query("select 1 from users where email = 'mobile@example.com'");
    assert.equal(users2.length, 0);
  } finally { await h.close(); }
});

test("mobile: the number never reaches logs, analytics or error records", async () => {
  const h = await startHarness({ ALLOW_MOCK_PAYMENTS: "true" });
  const lines: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  const capture = (...a: unknown[]) => { lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  console.log = capture; console.error = capture; console.warn = capture; console.info = capture;
  try {
    const p = await h.user("nolog@example.com", "No Log");
    await p.send("PUT", "/api/profile", { ...PROFILE, mobileNumber: MOBILE, mobileConsent: true });
    await p.send("PUT", "/api/profile", { ...PROFILE, mobileNumber: "not a number 98765" }); // refused, and the error names no number
    await p.send("POST", "/api/analytics/event", { name: "page_view", props: { route: "profile", mobile: MOBILE_E164 } });
    await p.send("POST", "/api/feedback", { rating: 4, comment: "call me on 9876543210" });
  } finally {
    console.log = saved.log; console.error = saved.error; console.warn = saved.warn; console.info = saved.info;
  }
  try {
    for (const l of lines) assert.ok(!/9876543210/.test(l), `a log line holds the number: ${l.slice(0, 120)}`);
    const stores = await h.db.query(`select (select count(*)::int from analytics_events where props::text like '%9876543210%') as a,
      (select count(*)::int from error_events where message like '%9876543210%') as e,
      (select count(*)::int from admin_audit where after_state::text like '%9876543210%') as aud`);
    assert.deepEqual(stores[0], { a: 0, e: 0, aud: 0 }, "no analytics, error or audit row holds the number");
  } finally { await h.close(); }
});

// ---------- coupons ----------

test("coupons: the defaults are Plus, 30 days, no AI credits, redeemable for 14 days", async () => {
  assert.deepEqual({ ...COUPON_DEFAULTS }, { plan: "plus", days: 30, credits: 0, redeemDays: 14 });
  const now = new Date("2026-12-05T00:00:00Z");
  const d = couponBatchInput({ labels: ["Asha"] }, ADMIN, now);
  assert.equal(d.plan, "plus");
  assert.equal(d.days, 30);
  assert.equal(d.credits, 0);
  assert.equal(d.redeemBy.toISOString(), "2026-12-19T00:00:00.000Z", "14 days ahead");
  assert.deepEqual(d.labels, ["Asha"]);
  const explicit = couponBatchInput({ labels: ["x"], plan: "basic", days: 7, credits: 20, redeemBy: "2026-12-30T00:00:00Z" }, ADMIN, now);
  assert.equal(explicit.plan, "basic");
  assert.equal(explicit.days, 7);
  assert.equal(explicit.credits, 20);
  assert.equal(explicit.redeemBy.toISOString(), "2026-12-30T00:00:00.000Z");
});

test("coupons: an admin who leaves the fields out gets the defaults, and redeeming gives Plus for 30 days", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" });
  try {
    const boss = await h.user(ADMIN, "Boss");
    const made = await boss.send("POST", "/api/admin/licences", { labels: ["Asha"] });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const row = (await h.db.query<{ plan: string; days: number; credits: number; redeem_by: Date; created_at: Date }>(
      "select plan, days, credits, redeem_by, created_at from launch_batches order by created_at desc limit 1"))[0];
    assert.equal(row.plan, "plus");
    assert.equal(row.days, 30);
    assert.equal(row.credits, 0);
    const ahead = (new Date(row.redeem_by).getTime() - Date.now()) / 86_400_000;
    assert.ok(ahead > 13.9 && ahead < 14.1, `redeem-by is about 14 days ahead (${ahead.toFixed(2)})`);

    const asha = await h.user("asha@example.com", "Asha");
    const r = await asha.send("POST", "/api/licences/redeem", { code: made.body.codes[0].code });
    assert.equal(r.status, 200);
    assert.match(r.body.text, /^Free coupon access, ends /);
    const acct = await asha.send("GET", "/api/account");
    assert.equal(acct.body.subscription.plan, "plus");
    assert.equal(acct.body.subscription.provider, "launch");
    const days = (new Date(acct.body.subscription.periodEnd).getTime() - Date.now()) / 86_400_000;
    assert.ok(days > 29 && days < 30.5, `Plus for about 30 days (${days.toFixed(1)})`);
    assert.equal(acct.body.subscription.autoRenews, false, "a coupon never renews");
  } finally { await h.close(); }
});

// ---------- feedback category ----------

test("feedback: a category, an optional rating, and the page; the admin sees the category", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN });
  try {
    const p = await h.user("fb@example.com", "Fb");
    assert.equal((await p.send("POST", "/api/feedback", { category: "confusing", comment: "Where is the coupon box?", page: "plans" })).status, 201);
    assert.equal((await p.send("POST", "/api/feedback", { category: "broken", page: "jobs" })).body.error, "rating_or_comment", "nothing to say is refused");
    assert.equal((await p.send("POST", "/api/feedback", { rating: 6, category: "slow" })).body.error, "rating_1_to_5");
    assert.equal((await p.send("POST", "/api/feedback", { rating: 3, comment: "ok" })).status, 201, "a rating alone still works");
    assert.equal((await p.send("POST", "/api/feedback", { comment: "odd", category: "made-up" })).status, 201, "an unknown category becomes other");
    const boss = await h.user(ADMIN, "Boss");
    const rows = (await boss.send("GET", "/api/admin/feedback")).body.rows as { category: string; rating: number | null; comment: string }[];
    assert.ok(rows.some((r) => r.category === "confusing"));
    assert.ok(rows.some((r) => r.category === "other" && r.comment === "odd"));
    assert.ok(rows.some((r) => r.rating === null), "rating is optional");
  } finally { await h.close(); }
});

// ---------- admin host ----------

test("admin host: /api/admin answers only for the admin Host, with an admin session; the main host gets 404", async () => {
  const h = await startHarness({ ADMIN_HOST: "admin.test.local", ADMIN_EMAILS: ADMIN });
  try {
    const boss = await signIn(h.url, "admin.test.local", ADMIN);
    const member = await signIn(h.url, "admin.test.local", "asha@example.com");
    const onAdmin = (cookie: string, path = "/api/admin/overview") => raw(h.url, "admin.test.local", "GET", path, { cookie });
    const onMain = (cookie: string, path = "/api/admin/overview") => raw(h.url, "getmedeployed.test", "GET", path, { cookie });

    assert.equal((await onAdmin(boss.cookie)).status, 200, "right host, admin: allowed");
    assert.equal((await onAdmin(member.cookie)).status, 403, "right host, not an admin: refused");
    assert.equal((await onAdmin("")).status, 401, "right host, no session: refused");
    assert.equal((await onMain(boss.cookie)).status, 404, "wrong host, admin session: a plain 404");
    assert.equal((await onMain(boss.cookie, "/api/admin/licences")).status, 404, "every admin path, not just one");
    assert.equal((await onMain("", "/api/admin/payments/ledger")).status, 404, "wrong host, no session: also 404, not 401");
    assert.equal((await onMain(boss.cookie, "/api/admin/audit")).body.error, "not_found");
  } finally { await h.close(); }
});

test("admin host: the admin site reports itself; the main site does not; the session cookie has no Domain", async () => {
  const h = await startHarness({ ADMIN_HOST: "admin.test.local", ADMIN_EMAILS: ADMIN });
  try {
    const onAdmin = (await raw(h.url, "admin.test.local", "GET", "/api/public/config")).body;
    assert.equal(onAdmin.site.onAdminHost, true);
    assert.equal(onAdmin.site.adminHostConfigured, true);
    const onMain = (await raw(h.url, "getmedeployed.test", "GET", "/api/public/config")).body;
    assert.equal(onMain.site.onAdminHost, false);
    assert.equal(onMain.site.adminHostConfigured, true);

    const boss = await signIn(h.url, "admin.test.local", ADMIN);
    assert.doesNotMatch(boss.setCookie, /domain=/i, "host-only cookie");
  } finally { await h.close(); }
});

test("admin host: its own origin is accepted for requests, and other origins are not", async () => {
  const h = await startHarness({ ADMIN_HOST: "admin.test.local", ADMIN_EMAILS: ADMIN });
  try {
    const ok = await raw(h.url, "admin.test.local", "POST", "/api/auth/logout", { origin: "https://admin.test.local" });
    assert.equal(ok.status, 204, "the admin origin is allowed");
    const bad = await raw(h.url, "admin.test.local", "POST", "/api/auth/logout", { origin: "https://evil.example" });
    assert.equal(bad.status, 403, "another origin is refused");
  } finally { await h.close(); }
});

test("admin host off: /api/admin works on the main host as before", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN });
  try {
    const boss = await signIn(h.url, "localhost", ADMIN);
    assert.equal((await raw(h.url, "localhost", "GET", "/api/admin/overview", { cookie: boss.cookie })).status, 200);
    const cfg = (await raw(h.url, "localhost", "GET", "/api/public/config")).body;
    assert.equal(cfg.site.adminHostConfigured, false);
    assert.equal(cfg.site.onAdminHost, false);
  } finally { await h.close(); }
});

test("admin host config: a host name only, lower case, and never the main site's own host", () => {
  assert.equal(normaliseHost(" Admin.GetMeDeployed.in "), "admin.getmedeployed.in");
  assert.equal(normaliseHost("https://admin.example.com/x"), "");
  assert.equal(normaliseHost("admin example.com"), "");
  assert.equal(normaliseHost(""), "");
  const cfg = loadConfig({ JWT_SECRET: "x".repeat(40), DATABASE_URL: "postgres://u:p@localhost/db", ADMIN_HOST: "admin.getmedeployed.in", NODE_ENV: "production", ALLOWED_ORIGINS: "https://getmedeployed.in" } as NodeJS.ProcessEnv);
  assert.equal(cfg.adminHost, "admin.getmedeployed.in");
  assert.ok(cfg.allowedOrigins.includes("https://admin.getmedeployed.in"), "admin origin added");
  assert.ok(cfg.allowedOrigins.includes("https://getmedeployed.in"), "main origin kept");
  assert.throws(() => loadConfig({ JWT_SECRET: "x".repeat(40), DATABASE_URL: "postgres://u:p@localhost/db", ADMIN_HOST: "https://bad/path", NODE_ENV: "production" } as NodeJS.ProcessEnv), /ADMIN_HOST/);
});
