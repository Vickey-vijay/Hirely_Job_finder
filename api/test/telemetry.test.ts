import { test } from "node:test";
import assert from "node:assert/strict";
import { startHarness, ORIGIN, type Harness } from "./harness.js";
import { sanitiseEvents, truncateIp, parseUserAgent, emailKey, runTelemetryRetention, optedOut } from "../src/telemetry.js";
import { csvCell, toCsv } from "../src/launch/csv.js";
import { TERMS_VERSION } from "../src/legal.js";

const ADMIN = "boss@hirely.test";
const ENV = { ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" };
const SECRET = "x".repeat(40); // same as the harness JWT secret

// ---------- Pure rules ----------

test("events: only fixed names, slug elements and route names survive; at most 20 per call", () => {
  const out = sanitiseEvents([
    { n: "click", p: { el: "apply_now", route: "matches", text: "Apply to Acme" } },
    { n: "page_view", p: { route: "/matches/123?x=1" } },
    { n: "click", p: { el: "Type Here john@x.test" } },
    { n: "keystroke", p: { el: "a" } },
    { n: "click", p: { el: "a".repeat(61) } },
  ]);
  assert.deepEqual(out.map((e) => e.name), ["click", "page_view", "click", "click"]);
  assert.deepEqual(out[0], { name: "click", el: "apply_now", route: "matches" });
  assert.equal(out[1].route, "other", "a route with an id or query is not a route name");
  assert.equal(out[2].el, null, "text in an element slot is dropped, the event is still counted");
  assert.equal(out[3].el, null);
  assert.equal(sanitiseEvents(Array.from({ length: 30 }, () => ({ n: "click" }))).length, 20);
  assert.deepEqual(sanitiseEvents("not a list"), []);
});

test("IP: IPv4 keeps the /24, IPv6 keeps the /48, mapped IPv4 is read as IPv4", () => {
  assert.equal(truncateIp("203.0.113.77"), "203.0.113.0");
  assert.equal(truncateIp("::ffff:198.51.100.9"), "198.51.100.0");
  assert.equal(truncateIp("2001:db8:85a3:1234:5678:8a2e:370:7334"), "2001:db8:85a3::");
  assert.equal(truncateIp("2001:db8::1"), "2001:db8:0::");
  assert.equal(truncateIp("not an ip"), null);
  assert.equal(truncateIp(undefined), null);
});

test("user agent: only a browser family and an OS family come out", () => {
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"), { browser: "Chrome", os: "Windows" });
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"), { browser: "Safari", os: "iOS" });
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0"), { browser: "Edge", os: "Windows" });
  assert.deepEqual(parseUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36"), { browser: "Chrome", os: "Android" });
  assert.deepEqual(parseUserAgent(undefined), { browser: "Other", os: "Other" });
});

test("opt-out: Do Not Track and Sec-GPC both count", () => {
  assert.equal(optedOut({ dnt: "1" }), true);
  assert.equal(optedOut({ gpc: "1" }), true);
  assert.equal(optedOut({ dnt: "0" }), false);
  assert.equal(optedOut({}), false);
});

test("CSV: cells that start with a formula character are neutralised", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-2"), "'-2");
  assert.equal(csvCell("@sum"), "'@sum");
  assert.equal(toCsv(["a"], [["ok"]]), "a\r\nok\r\n");
});

test("email key: a keyed hash, not the address", () => {
  const k = emailKey(SECRET, "Asha@Example.com ");
  assert.equal(k, emailKey(SECRET, "asha@example.com"));
  assert.equal(k.includes("asha"), false);
  assert.notEqual(k, emailKey("y".repeat(40), "asha@example.com"));
});

// ---------- Endpoints ----------

const rawPost = (h: Harness, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(h.url + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers }, body: JSON.stringify(body) });

test("POST /api/t: 204 signed out and signed in, DNT and GPC record nothing, the body is capped", async () => {
  const h = await startHarness(ENV);
  try {
    const a = await h.user("asha@example.com");
    assert.equal((await rawPost(h, "/api/t", { events: [{ n: "page_view", p: { route: "home" } }] })).status, 204);
    assert.equal((await a.send("POST", "/api/t", { events: [{ n: "click", p: { el: "save_job", route: "matches" } }] })).status, 204);
    assert.equal((await rawPost(h, "/api/t", { events: [{ n: "click", p: { el: "dnt_button" } }] }, { DNT: "1" })).status, 204);
    assert.equal((await rawPost(h, "/api/t", { events: [{ n: "click", p: { el: "gpc_button" } }] }, { "Sec-GPC": "1" })).status, 204);

    const rows = await h.db.query<{ user_id: string | null; el: string }>("select user_id, el from telemetry_events order by id");
    assert.equal(rows.length, 2, "only the two allowed batches are stored");
    assert.equal(rows[0].user_id, null, "signed-out event has no user");
    assert.equal(rows[1].user_id, a.id);
    assert.equal(rows.some((r) => (r.el ?? "").includes("_button")), false, "opted-out events never reach the database");

    const days = await h.db.query("select 1 from user_activity_days where user_id = $1", [a.id]);
    assert.equal(days.length, 1, "the signed-in batch marks the day active");

    const tooMany = await rawPost(h, "/api/t", { events: Array.from({ length: 21 }, () => ({ n: "click" })) });
    assert.equal(tooMany.status, 400);
    assert.equal((await rawPost(h, "/api/t", { events: "x" })).status, 400);
    const big = await rawPost(h, "/api/t", { events: [{ n: "click", p: { el: "x".repeat(5000) } }] });
    assert.equal(big.status, 413, "bodies over 4 KB are refused");
  } finally { await h.close(); }
});

test("POST /api/t: a person with analytics switched off leaves no rows", async () => {
  const h = await startHarness(ENV);
  try {
    const a = await h.user("asha@example.com");
    await h.db.query("update users set analytics_off = true where id = $1", [a.id]);
    assert.equal((await a.send("POST", "/api/t", { events: [{ n: "click", p: { el: "save_job" } }] })).status, 204);
    assert.equal((await h.db.query("select 1 from telemetry_events where user_id = $1", [a.id])).length, 0);
    assert.equal((await h.db.query("select 1 from user_activity_days where user_id = $1", [a.id])).length, 0);
  } finally { await h.close(); }
});

test("sign-in log: failures and successes with full IP, truncated IP, browser family; failures keep no address", async () => {
  const h = await startHarness(ENV);
  try {
    const a = await h.user("asha@example.com");
    const sent = await rawPost(h, "/api/auth/email/start", { email: "bala@example.com" }, { "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36" });
    assert.equal(sent.status, 200);
    const bad = await rawPost(h, "/api/auth/email/verify", { email: "bala@example.com", code: "000000", acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true }, { "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36" });
    assert.equal(bad.status, 401);

    const fail = (await h.db.query<{ outcome: string; reason: string; ip: string; ip_prefix: string; browser: string; os: string; email_key: string | null; user_id: string | null }>(
      "select outcome, reason, ip, ip_prefix, browser, os, email_key, user_id from signin_log where outcome = 'failure'"))[0];
    assert.equal(fail.reason, "invalid_code");
    assert.equal(fail.browser, "Chrome");
    assert.equal(fail.os, "Windows");
    assert.equal(fail.email_key, emailKey(SECRET, "bala@example.com"), "failures are matched by a keyed hash");
    assert.ok(fail.ip.includes("127.0.0.1"), "the full address is in the security log");
    assert.equal(fail.ip_prefix, "127.0.0.0", "the truncated address is kept beside it");
    const everything = JSON.stringify(await h.db.query("select * from signin_log"));
    assert.equal(everything.includes("bala@example.com"), false, "the address itself is not stored in the sign-in log");

    const ok = (await h.db.query<{ outcome: string; user_id: string }>("select outcome, user_id from signin_log where outcome = 'success'"))[0];
    assert.equal(ok.outcome, "success");
    assert.equal(ok.user_id, a.id);
  } finally { await h.close(); }
});

test("lockout: ten failed sign-ins lock that email for 15 minutes, then it opens again", async () => {
  const h = await startHarness(ENV);
  try {
    for (let i = 0; i < 10; i++) {
      await h.db.query("insert into signin_log (outcome, method, reason, email_key, ip, browser, os) values ('failure', 'email', 'invalid_code', $1, '127.0.0.1', 'Other', 'Other')", [emailKey(SECRET, "victim@example.com")]);
    }
    const body = { email: "victim@example.com", code: "123456", acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true };
    const locked = await rawPost(h, "/api/auth/email/verify", body);
    assert.equal(locked.status, 429);
    assert.equal((await locked.json()).error, "too_many_failed_signins");

    await h.db.query("update signin_log set created_at = now() - interval '20 minutes'");
    const later = await rawPost(h, "/api/auth/email/verify", body);
    assert.equal(later.status, 401, "after the window the normal invalid-code answer returns");
  } finally { await h.close(); }
});

test("lockout: many failures from one address lock sign-in from it, for every account", async () => {
  const h = await startHarness(ENV);
  try {
    await h.browser().signIn("first@example.com"); // a real request, so the address is the one the server sees
    const ip = (await h.db.query<{ ip: string }>("select ip from signin_log order by id desc limit 1"))[0].ip;
    for (let i = 0; i < 30; i++) {
      await h.db.query("insert into signin_log (outcome, method, reason, ip, browser, os) values ('failure', 'google', 'invalid_token', $1, 'Other', 'Other')", [ip]);
    }
    const r = await h.browser().signIn("someone@example.com");
    assert.equal(r.status, 429);
    assert.equal(r.body.error, "too_many_failed_signins");
  } finally { await h.close(); }
});

test("18 or older: sign-in is refused without the confirmation, and the time is kept once it is given", async () => {
  const h = await startHarness(ENV);
  try {
    const b = h.browser();
    const refused = await b.send("POST", "/api/auth/google", { credential: "cred:age@example.com:Age Test", confirmedAge18: false });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error, "age_confirmation_required");
    const ok = await b.signIn("age@example.com", "Age Test");
    assert.equal(ok.status, 200);
    const row = await h.db.query<{ age_confirmed_at: Date | null }>("select age_confirmed_at from users where email = 'age@example.com'");
    assert.ok(row[0].age_confirmed_at, "confirmation time stored");
  } finally { await h.close(); }
});

test("origin: a request with the session cookie must name an allowed origin; cross-site is refused", async () => {
  const h = await startHarness(ENV);
  try {
    const signed = await rawPost(h, "/api/auth/google", { credential: "cred:orig@example.com:Orig Test", acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true });
    const cookie = (signed.headers.get("set-cookie") ?? "").split(";")[0];
    assert.ok(cookie.startsWith("hirely_session="));
    const patch = (headers: Record<string, string>) => fetch(h.url + "/api/analytics/settings", {
      method: "PATCH", headers: { "Content-Type": "application/json", Cookie: cookie, ...headers }, body: JSON.stringify({ enabled: true }),
    });
    assert.equal((await patch({})).status, 403, "cookie without an Origin is refused");
    assert.equal((await patch({ Origin: "https://evil.test" })).status, 403);
    assert.equal((await patch({ Origin: ORIGIN, "Sec-Fetch-Site": "same-site" })).status, 200, "allowed origin is accepted");
    assert.equal((await patch({ Origin: ORIGIN, "Sec-Fetch-Site": "cross-site" })).status, 403, "cross-site metadata is refused even with an allowed Origin");
    assert.equal((await patch({ "Sec-Fetch-Site": "cross-site" })).status, 403, "cross-site metadata is refused without an Origin");
    // No session and no Origin: a non-browser caller is still allowed through to the handler.
    const anon = await fetch(h.url + "/api/auth/email/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "nobody@example.com" }) });
    assert.notEqual(anon.status, 403);
  } finally { await h.close(); }
});

test("API answers are never cached", async () => {
  const h = await startHarness(ENV);
  try {
    const r = await fetch(h.url + "/api/auth/me");
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.match(r.headers.get("permissions-policy") ?? "", /camera=\(\)/);
  } finally { await h.close(); }
});

test("admin telemetry: admin only; actives, buttons and CSV; the sign-in view shows the full address", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const a = await h.user("asha@example.com");
    await a.send("POST", "/api/t", { events: [{ n: "click", p: { el: "save_job", route: "matches" } }, { n: "page_view", p: { route: "dashboard" } }] });

    assert.equal((await a.send("GET", "/api/admin/telemetry/actives")).status, 403);
    const actives = await boss.send("GET", "/api/admin/telemetry/actives");
    assert.equal(actives.status, 200);
    assert.ok(actives.body.dau >= 1 && actives.body.wau >= 1 && actives.body.mau >= 1);

    const buttons = await boss.send("GET", "/api/admin/telemetry/buttons");
    assert.deepEqual(buttons.body.rows.map((r: { el: string }) => r.el), ["save_job"]);

    const signins = await boss.send("GET", "/api/admin/telemetry/signins");
    assert.ok(signins.body.rows.some((r: { ip: string | null }) => r.ip?.includes("127.0.0.1")), "admin sees the full address");

    assert.equal((await boss.send("GET", "/api/admin/telemetry/export.csv?table=nope")).status, 400);
    const csv = await boss.send("GET", "/api/admin/telemetry/export.csv?table=events");
    assert.equal(csv.status, 200);
    assert.match(String(csv.body), /^day,name,el,route,signed_in,events\r\n/);
  } finally { await h.close(); }
});

test("account deletion removes telemetry and sign-in rows; the export carries them", async () => {
  const h = await startHarness(ENV);
  try {
    const a = await h.user("asha@example.com");
    await a.send("POST", "/api/t", { events: [{ n: "click", p: { el: "save_job" } }] });
    await h.db.query("insert into signin_log (outcome, method, reason, email_key, browser, os) values ('failure', 'email', 'invalid_code', $1, 'Other', 'Other')", [emailKey(SECRET, "asha@example.com")]);

    const exp = await a.send("GET", "/api/account/export");
    assert.equal(exp.status, 200);
    assert.ok(exp.body.signIns.length >= 1);
    assert.ok(exp.body.activeDays.length >= 1);
    assert.ok(exp.body.usageEvents.length >= 1);

    assert.equal((await a.send("DELETE", "/api/account")).status, 204);
    assert.equal((await h.db.query("select 1 from telemetry_events where user_id = $1", [a.id])).length, 0);
    assert.equal((await h.db.query("select 1 from user_activity_days where user_id = $1", [a.id])).length, 0);
    assert.equal((await h.db.query("select 1 from signin_log where email_key = $1", [emailKey(SECRET, "asha@example.com")])).length, 0);
  } finally { await h.close(); }
});

test("retention: old raw rows roll into totals with the same numbers; old sign-ins expire at 180 days", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const a = await h.user("asha@example.com");
    await h.db.query("insert into telemetry_events (created_at, user_id, name, el, route, source) values (now() - interval '100 days', $1, 'click', 'save_job', 'matches', 'browser'), (now() - interval '100 days', $1, 'click', 'save_job', 'matches', 'browser')", [a.id]);
    await h.db.query("insert into ai_ledger (user_id, feature, status, credits, tokens_in, tokens_out, est_cost_paise, month, created_at) values ($1, 'chat', 'committed', 1, 1000, 300, 50, '2026-01', now() - interval '100 days')", [a.id]);
    await h.db.query("insert into signin_log (created_at, outcome, method, browser, os) values (now() - interval '200 days', 'success', 'email', 'Other', 'Other'), (now() - interval '10 days', 'success', 'email', 'Other', 'Other')");

    const aiBefore = await boss.send("GET", "/api/admin/telemetry/ai?days=365");
    const clicksBefore = (await boss.send("GET", "/api/admin/telemetry/buttons?days=365")).body.rows;
    const fundsBefore = (await boss.send("GET", "/api/admin/telemetry/funnel?days=90")).body.pageViews;

    const counts = await runTelemetryRetention(h.db);
    assert.ok(counts.telemetry_rolled >= 1, "the two old click rows are rolled into totals");
    const rolled = await h.db.query<{ events: string }>("select sum(events)::text as events from telemetry_daily where name = 'click' and el = 'save_job'");
    assert.equal(Number(rolled[0].events), 2);
    assert.equal(counts.ai_rolled, 1);
    assert.equal(counts.signin_log, 1, "the 200-day-old sign-in is deleted, the 10-day-old one is kept");
    assert.equal((await h.db.query("select 1 from telemetry_events where created_at < now() - interval '90 days'")).length, 0);
    assert.equal((await h.db.query("select 1 from ai_ledger where status = 'committed' and created_at < now() - interval '90 days'")).length, 0);

    const aiAfter = await boss.send("GET", "/api/admin/telemetry/ai?days=365");
    assert.deepEqual(aiAfter.body.byFeature, aiBefore.body.byFeature, "AI totals are the same after the rollup");
    const clicksAfter = (await boss.send("GET", "/api/admin/telemetry/buttons?days=365")).body.rows;
    assert.deepEqual(clicksAfter, clicksBefore, "button totals are the same after the rollup");
    assert.equal((await boss.send("GET", "/api/admin/telemetry/funnel?days=90")).body.pageViews, fundsBefore);
  } finally { await h.close(); }
});
