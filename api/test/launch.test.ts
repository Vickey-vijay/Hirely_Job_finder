import { test } from "node:test";
import assert from "node:assert/strict";
import { startHarness, fakeLlm, type Harness, type Person } from "./harness.js";
import { runAi } from "../src/ai-run.js";
import { runRetention } from "../src/launch/analytics.js";
import { refundGrant, MoneyError } from "../src/launch/money.js";
import { loadConfig } from "../src/config.js";
import { B32, hashCode } from "../src/launch/codes.js";

const ADMIN = "boss@hirely.test";
const ENV = { ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" };
const MANUAL_ENV = {
  ...ENV, PAY_WHATSAPP: "919876543210", PAY_UPI_ID: "founder@okaxis", PAYEE_LEGAL_NAME: "Test Founder",
  BUSINESS_ADDRESS: "1 Test Road, Chennai", CONTACT_EMAIL: "help@hirely.test", GRIEVANCE_NAME: "Test Officer",
};

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function india(h: Harness, p: Person) {
  await h.db.query("insert into profiles (user_id, home_country) values ($1, 'IN') on conflict (user_id) do update set home_country = 'IN'", [p.id]);
}

const grant = (admin: Person, email: string, body: Record<string, unknown>) =>
  admin.send("POST", "/api/admin/payments/grant", { email, confirmEmail: email, confirmed: true, ...body });

const count = async (h: Harness, sql: string, params: unknown[] = []) =>
  Number((await h.db.query<{ n: string }>(`select count(*)::text as n from (${sql}) x`, params))[0].n);

// ---------- Admin rights ----------

test("every admin route refuses people who are not admins: 401 when signed out, 403 when signed in", async () => {
  const h = await startHarness(ENV);
  try {
    const anon = h.browser();
    const asha = await h.user("asha@x.test");
    const routes: [string, string][] = [
      ["GET", "/api/admin/payments/lookup?email=a@b.test"], ["POST", "/api/admin/payments/grant"],
      ["POST", "/api/admin/payments/revoke"], ["POST", "/api/admin/payments/refund"],
      ["GET", "/api/admin/payments/ledger"], ["GET", "/api/admin/payments/ledger.csv"], ["GET", "/api/admin/payments/summary"],
      ["POST", "/api/admin/licences"], ["GET", "/api/admin/licences"],
      ["POST", "/api/admin/licences/00000000-0000-0000-0000-000000000000/disable"],
      ["GET", "/api/admin/feedback"], ["GET", "/api/admin/feedback.csv"], ["GET", "/api/admin/audit"],
      ["GET", "/api/admin/errors"], ["GET", "/api/admin/analytics"],
    ];
    for (const [m, p] of routes) {
      const body = m === "POST" ? {} : undefined;
      assert.equal((await anon.send(m, p, body)).status, 401, `${m} ${p} signed out`);
      assert.equal((await asha.send(m, p, body)).status, 403, `${m} ${p} signed in, not admin`);
    }
    const boss = await h.user(ADMIN);
    assert.equal((await boss.send("GET", "/api/admin/analytics")).status, 200);
  } finally { await h.close(); }
});

// ---------- Manual payments ----------

test("manual grant: UPI needs a 12-digit reference, India only, a price that matches or a note, and no reused reference", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    const base = { plan: "basic", method: "upi", amountPaise: 9900 };
    let r = await grant(boss, "asha@x.test", { ...base, reference: "123456789012" });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, "india_only");

    await india(h, asha);
    r = await grant(boss, "asha@x.test", { ...base, reference: "12345" });
    assert.equal(r.body.error, "upi_reference_must_be_12_digits");
    r = await grant(boss, "asha@x.test", { ...base, reference: "123456789012", amountPaise: 19900 });
    assert.equal(r.body.error, "price_note_required");
    r = await grant(boss, "asha@x.test", { ...base, reference: " 1234 5678 9012 " });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.plan, "basic");
    r = await grant(boss, "asha@x.test", { ...base, reference: "123456789012" });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, "duplicate_reference", "the same UTR, typed differently, is still a duplicate");

    r = await boss.send("POST", "/api/admin/payments/grant", { email: "asha@x.test", confirmEmail: "someone@else.test", confirmed: true, ...base, reference: "111122223333" });
    assert.equal(r.body.error, "confirmation_required");
    r = await grant(boss, "asha@x.test", { ...base, reference: "555566667777", method: "cash" });
    assert.equal(r.body.error, "invalid_method", "cash is not a payment method");

    const bill = (await asha.send("GET", "/api/billing")).body;
    assert.equal(bill.subscription.plan, "basic");
    assert.equal(bill.subscription.autoRenews, false, "manual plans never auto-renew");
    assert.equal(bill.subscription.planName, "Basic");
  } finally { await h.close(); }
});

test("grants stack on the current expiry, the better plan applies, and the plan ends by itself", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    await india(h, asha);
    const first = await grant(boss, "asha@x.test", { plan: "basic", days: 30, method: "bank", reference: "BANKREF-0001", amountPaise: 9900 });
    assert.equal(first.status, 201);
    const second = await grant(boss, "asha@x.test", { plan: "plus", days: 10, method: "upi", reference: "222233334444", amountPaise: 19900 });
    assert.equal(second.status, 201);
    const end1 = new Date(first.body.periodEnd).getTime();
    const end2 = new Date(second.body.periodEnd).getTime();
    assert.ok(Math.abs(end2 - end1 - 10 * 86_400_000) < 60_000, "the second grant extends from the first expiry");
    const bill = (await asha.send("GET", "/api/billing")).body;
    assert.equal(bill.subscription.plan, "plus", "the better plan applies for the whole stack");

    // Expiry by itself: nothing to do, the plan simply stops counting.
    await h.db.query("update subscriptions set current_period_end = now() - interval '1 day' where provider = 'manual'");
    assert.equal((await asha.send("GET", "/api/billing")).body.subscription, null);
  } finally { await h.close(); }
});

test("ledger is append-only; revoke ends access; refund needs the window, no credits used, and a unique reference", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    const ben = await h.user("ben@x.test");
    await india(h, asha); await india(h, ben);
    const g1 = await grant(boss, "asha@x.test", { plan: "basic", method: "upi", reference: "300000000001", amountPaise: 9900 });
    await assert.rejects(h.db.query("update payment_ledger set amount_paise = 1 where id = $1", [g1.body.ledgerId]), /append-only/);
    await assert.rejects(h.db.query("delete from payment_ledger where id = $1", [g1.body.ledgerId]), /append-only/);

    const refundBody = (grantId: string, email: string, extra: Record<string, unknown> = {}) =>
      boss.send("POST", "/api/admin/payments/refund", { grantId, reference: "400000000001", note: "", confirmEmail: email, confirmed: true, sameAccount: true, ...extra });
    let r = await refundBody(g1.body.ledgerId, "asha@x.test", { sameAccount: false });
    assert.equal(r.body.error, "same_account_confirmation_required");
    r = await refundBody(g1.body.ledgerId, "asha@x.test");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.refundDueBy);
    assert.equal((await asha.send("GET", "/api/billing")).body.subscription, null, "a refund revokes the access at the same time");
    r = await refundBody(g1.body.ledgerId, "asha@x.test", { reference: "400000000002" });
    assert.equal(r.body.error, "already_refunded");

    // Credits used: no refund.
    const g2 = await grant(boss, "ben@x.test", { plan: "basic", method: "upi", reference: "300000000002", amountPaise: 9900 });
    await h.db.query("update credit_grants set used = 1 where user_id = $1", [ben.id]);
    r = await boss.send("POST", "/api/admin/payments/refund", { grantId: g2.body.ledgerId, reference: "400000000003", note: "", confirmEmail: "ben@x.test", confirmed: true, sameAccount: true });
    assert.equal(r.body.error, "credits_used");

    // Window: after 7 days no refund (tested through the same function with a later clock).
    await assert.rejects(refundGrant(h.db, g2.body.ledgerId, { adminEmail: ADMIN, reference: "400000000004", note: "", now: new Date(Date.now() + 8 * 86_400_000) }),
      (e: unknown) => e instanceof MoneyError && e.code === "refund_window_closed");

    // Revoke is not a refund: no refund row, access ends, a second revoke is refused.
    const g3 = await grant(boss, "ben@x.test", { plan: "plus", method: "bank", reference: "BANK-REF-333", amountPaise: 19900 });
    r = await boss.send("POST", "/api/admin/payments/revoke", { grantId: g3.body.ledgerId, reason: "chargeback check", confirmEmail: "ben@x.test", confirmed: true });
    assert.equal(r.status, 200);
    assert.equal(await count(h, "select 1 from payment_ledger where grant_id = $1 and kind = 'refund'", [g3.body.ledgerId]), 0);
    assert.notEqual((await ben.send("GET", "/api/billing")).body.subscription?.plan, "plus", "the revoked plus is gone; the basic grant is still live");
    r = await boss.send("POST", "/api/admin/payments/revoke", { grantId: g3.body.ledgerId, reason: "again", confirmEmail: "ben@x.test", confirmed: true });
    assert.equal(r.body.error, "already_revoked");

    // Every change is in the audit list, with who and what.
    const audit = (await boss.send("GET", "/api/admin/audit")).body.rows as { action: string; adminEmail: string }[];
    assert.ok(audit.some((a) => a.action === "refund" && a.adminEmail === ADMIN));
    assert.ok(audit.some((a) => a.action === "grant"));
  } finally { await h.close(); }
});

test("manual pay: order code and WhatsApp link for India only; a code works once and must match the product", async () => {
  const h = await startHarness(MANUAL_ENV);
  try {
    const cfg = (await h.browser().send("GET", "/api/public/config")).body;
    assert.equal(cfg.manualPay.enabled, true);
    assert.equal(cfg.manualPay.whatsappNumber, "919876543210");
    assert.equal(cfg.manualPay.upiId, "founder@okaxis");

    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    assert.equal((await asha.send("POST", "/api/manual-pay/orders", { product: "basic" })).status, 403, "not India");
    await india(h, asha);
    const order = await asha.send("POST", "/api/manual-pay/orders", { product: "basic" });
    assert.equal(order.status, 201);
    assert.match(order.body.code, /^GMD-[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.ok(order.body.whatsappUrl.startsWith("https://wa.me/919876543210?text="));
    const msg = decodeURIComponent(order.body.whatsappUrl.split("text=")[1]);
    // The link carries the order code only: no email address (personal data stays out of URLs).
    assert.ok(msg.includes(order.body.code) && msg.includes("Rs 99, no extra charges") && !msg.includes("asha@x.test"));
    assert.equal(order.body.upiNote, order.body.code);
    assert.equal((await asha.send("POST", "/api/manual-pay/orders", { product: "gold" })).body.error, "invalid_product");

    let r = await grant(boss, "asha@x.test", { plan: "plus", method: "upi", reference: "500000000001", amountPaise: 19900, orderCode: order.body.code });
    assert.equal(r.body.error, "order_product_mismatch");
    r = await grant(boss, "asha@x.test", { plan: "basic", method: "upi", reference: "500000000001", amountPaise: 9900, orderCode: order.body.code.toLowerCase().replace("-", " ") });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    r = await grant(boss, "asha@x.test", { plan: "basic", method: "upi", reference: "500000000002", amountPaise: 9900, orderCode: order.body.code });
    assert.equal(r.body.error, "order_code_used");

    // Receipt: shows the payee, no GST number, and only the owner can open it.
    const list = (await asha.send("GET", "/api/receipts")).body.receipts;
    assert.equal(list.length, 1);
    const rc = (await asha.send("GET", `/api/receipts/${list[0].id}`)).body.receipt;
    assert.equal(rc.paidTo, "Test Founder");
    assert.equal(rc.amount, "Rs 99, no extra charges");
    assert.equal(rc.method, "UPI");
    assert.equal(rc.reference, "500000000001");
    assert.ok(!JSON.stringify(rc).includes("GSTIN"), "not a tax invoice, no GSTIN");
    const other = await h.user("ben@x.test");
    assert.equal((await other.send("GET", `/api/receipts/${list[0].id}`)).status, 404);

    // CSV: a formula in a note is neutralised.
    await grant(boss, "asha@x.test", { plan: "basic", method: "free", amountPaise: 0, note: "=2+2" });
    const csv = await boss.send("GET", "/api/admin/payments/ledger.csv");
    assert.match(String(csv.body), /^receipt_no,/);
    assert.ok(String(csv.body).includes("'=2+2"));
  } finally { await h.close(); }
});

test("manual pay is hidden when PAY_WHATSAPP is unset, and seller details are required before it can switch on", async () => {
  const h = await startHarness(ENV);
  try {
    const cfg = (await h.browser().send("GET", "/api/public/config")).body;
    assert.equal(cfg.manualPay.enabled, false);
    assert.equal(cfg.manualPay.whatsappNumber, "");
    const asha = await h.user("asha@x.test");
    await india(h, asha);
    assert.equal((await asha.send("POST", "/api/manual-pay/orders", { product: "basic" })).status, 404);
  } finally { await h.close(); }
  assert.throws(() => loadConfig({ JWT_SECRET: "x".repeat(40), DATABASE_URL: "postgres://u:p@localhost/db", PAY_WHATSAPP: "919876543210" }), /PAYEE_LEGAL_NAME/);
});

// ---------- Free launch licences ----------

test("launch licences: one code per account, atomic under concurrent redeem, generic errors, disable, CSV safety", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const labels = Array.from({ length: 12 }, (_, i) => `Reviewer ${i + 1}`);
    labels[0] = "=HYPERLINK(\"http://x\")";
    const batch = await boss.send("POST", "/api/admin/licences", { plan: "plus", days: 30, credits: 50, redeemBy: future(30), labels });
    assert.equal(batch.status, 201, JSON.stringify(batch.body));
    const codes: string[] = batch.body.codes.map((c: { code: string }) => c.code);
    assert.equal(codes.length, 12);
    assert.equal(B32.length, 32);
    assert.match(codes[0], /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    assert.ok(batch.body.csv.includes("'=HYPERLINK"), "a label that starts with = cannot run as a formula");
    assert.match(batch.body.warning, /CSV holds live codes/);
    // Stored as hashes only.
    assert.equal(await count(h, "select 1 from launch_codes where code_hash = $1", [hashCode(codes[0])]), 1, "stored as a hash");
    assert.equal(await count(h, "select 1 from launch_codes where code_hash = $1", [codes[0]]), 0, "the readable code is never stored");

    assert.equal((await boss.send("POST", "/api/admin/licences", { plan: "plus", days: 30, credits: 51, redeemBy: future(5), labels: ["x"] })).body.error, "credits_out_of_range");
    assert.equal((await boss.send("POST", "/api/admin/licences", { plan: "plus", days: 30, credits: 5, redeemBy: future(5), labels: Array(51).fill("x") })).body.error, "count_out_of_range");

    // Race: ten people, one code. Exactly one wins.
    const people = await Promise.all(Array.from({ length: 10 }, (_, i) => h.user(`race${i}@x.test`)));
    const results = await Promise.all(people.map((p) => p.send("POST", "/api/licences/redeem", { code: codes[1] })));
    assert.equal(results.filter((r) => r.status === 200).length, 1, "one winner");
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.status === 400 && r.body.error === "code_not_valid"));
    const winner = people[results.findIndex((r) => r.status === 200)];
    assert.equal((await winner.send("GET", "/api/billing")).body.subscription.plan, "plus");
    assert.equal((await winner.send("POST", "/api/licences/redeem", { code: codes[2] })).body.error, "one_licence_per_account");

    // Race: one person, three codes at once. One licence only, and the other codes stay unused.
    const greedy = await h.user("greedy@x.test");
    const three = await Promise.all([codes[3], codes[4], codes[5]].map((c) => greedy.send("POST", "/api/licences/redeem", { code: c })));
    assert.equal(three.filter((r) => r.status === 200).length, 1);
    const unused = await count(h, "select 1 from launch_codes where redeemed_at is null and disabled = false");
    assert.equal(unused, 12 - 2, "two redeemed so far, the rest unused");

    // Wrong, disabled and expired all look the same to the person.
    const wrong = await h.user("wrong@x.test");
    assert.equal((await wrong.send("POST", "/api/licences/redeem", { code: "AAAA-BBBB-CCCC-DDDD" })).body.error, "code_not_valid");
    const disabledId = (await h.db.query<{ id: string }>("select id from launch_codes where code_hash = $1", [hashCode(codes[6])]))[0];
    assert.ok(disabledId, "found the code row by hash");
    assert.equal((await boss.send("POST", `/api/admin/licences/${disabledId.id}/disable`, {})).status, 200);
    assert.equal((await wrong.send("POST", "/api/licences/redeem", { code: codes[6] })).body.error, "code_not_valid");

    const old = await boss.send("POST", "/api/admin/licences", { plan: "basic", days: 5, credits: 0, redeemBy: future(1), labels: ["late"] });
    await h.db.query("update launch_codes set redeem_by = now() - interval '1 minute' where batch_id = $1", [old.body.batchId]);
    assert.equal((await wrong.send("POST", "/api/licences/redeem", { code: old.body.codes[0].code })).body.error, "code_not_valid");

    const lic = (await boss.send("GET", "/api/admin/licences")).body;
    const b = lic.batches.find((x: { id: string }) => x.id === batch.body.batchId);
    assert.equal(b.used, 2);
    assert.equal(b.disabled, 1);
    assert.equal(b.unused, 9);
  } finally { await h.close(); }
});

test("licence redeem: at most 5 attempts an hour per account, and a licence never shortens a paid plan", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    await india(h, asha);
    const paid = await grant(boss, "asha@x.test", { plan: "plus", days: 30, method: "upi", reference: "600000000001", amountPaise: 19900 });
    const batch = await boss.send("POST", "/api/admin/licences", { plan: "basic", days: 10, credits: 0, redeemBy: future(30), labels: ["a", "b"] });
    const ok = await asha.send("POST", "/api/licences/redeem", { code: batch.body.codes[0].code });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.plan, "plus", "the better plan of the stack applies");
    assert.ok(new Date(ok.body.endsAt).getTime() >= new Date(paid.body.periodEnd).getTime() + 9 * 86_400_000, "the licence adds days after the paid period");

    const bad = await h.user("bad@x.test");
    for (let i = 0; i < 5; i++) assert.equal((await bad.send("POST", "/api/licences/redeem", { code: "AAAA-BBBB-CCCC-DDD" + i })).status, 400);
    assert.equal((await bad.send("POST", "/api/licences/redeem", { code: batch.body.codes[1].code })).status, 429, "sixth attempt in an hour is refused");
  } finally { await h.close(); }
});

// ---------- Analytics ----------

test("analytics: Do Not Track and Sec-GPC stop browser events; signed-out views count by route only; the switch stops new events; signup once", async () => {
  const h = await startHarness(ENV);
  try {
    const asha = await h.user("asha@x.test");
    assert.equal(await count(h, "select 1 from analytics_events where user_id = $1 and name = 'signup'", [asha.id]), 1);
    await asha.signIn("asha@x.test");
    assert.equal(await count(h, "select 1 from analytics_events where user_id = $1 and name = 'signup'", [asha.id]), 1, "signup is recorded once");

    const anon = h.browser();
    // Signed-out browser page views are cut. The server counts visits to the public config instead, by route name.
    await anon.send("POST", "/api/analytics/event", { name: "page_view", props: { route: "dashboard" } });
    assert.equal(await count(h, "select 1 from route_views"), 0, "no signed-out browser page views");
    const views = async () => Number((await h.db.query<{ v: number }>("select coalesce(sum(views), 0)::int as v from route_views where route = 'home'"))[0].v);
    await anon.send("GET", "/api/public/config");
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(await views(), 1, "one count per visit, by route name only");
    await fetch(h.url + "/api/public/config", { headers: { DNT: "1" } });
    await fetch(h.url + "/api/public/config", { headers: { "Sec-GPC": "1" } });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(await views(), 1, "DNT and Sec-GPC are respected");
    await anon.send("POST", "/api/analytics/event", { name: "apply_link_click", props: { route: "matches" } });
    assert.equal(await count(h, "select 1 from analytics_events where name = 'apply_link_click'"), 0, "signed-out people cannot record product events");

    await asha.send("POST", "/api/analytics/event", { name: "apply_link_click", props: { route: "matches", email: "a@b.test" } });
    const props = (await h.db.query<{ props: unknown }>("select props from analytics_events where name = 'apply_link_click'"))[0].props;
    assert.deepEqual(props, { route: "matches" }, "only whitelisted properties are kept");

    assert.equal((await asha.send("PATCH", "/api/analytics/settings", { enabled: false })).status, 200);
    assert.equal((await asha.send("GET", "/api/analytics/settings")).body.enabled, false);
    await asha.send("POST", "/api/analytics/event", { name: "apply_link_click", props: { route: "matches" } });
    assert.equal(await count(h, "select 1 from analytics_events where name = 'apply_link_click'"), 1, "switch off: nothing new");
    await asha.send("PATCH", "/api/analytics/settings", { enabled: true });
  } finally { await h.close(); }
});

test("sign-up with Do Not Track records no sign-up event; the account is still created", async () => {
  const h = await startHarness(ENV);
  try {
    const dnt = h.browser();
    const r = await dnt.send("POST", "/api/auth/google", { credential: "cred:dnt@x.test:Dnt Person" }, { DNT: "1" });
    assert.equal(r.status, 200);
    assert.equal(await count(h, "select 1 from analytics_events where name = 'signup'"), 0);
    assert.equal(await count(h, "select 1 from users where email = 'dnt@x.test'"), 1);
  } finally { await h.close(); }
});

test("feedback: 1 to 5, consent to quote is off by default, 5 an hour per account, admin only, never published", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    assert.equal((await asha.send("POST", "/api/feedback", { rating: 6 })).body.error, "rating_1_to_5");
    assert.equal((await asha.send("POST", "/api/feedback", { rating: 4, comment: "Good find", page: "dashboard" })).status, 201);
    const rows = (await boss.send("GET", "/api/admin/feedback")).body.rows as { consentQuote: boolean; comment: string }[];
    assert.equal(rows[0].consentQuote, false, "consent is off unless ticked");
    assert.equal(rows[0].comment, "Good find");
    assert.equal((await asha.send("POST", "/api/feedback", { rating: 5, consentQuote: true })).status, 201);
    let created = 2;
    for (let i = 0; i < 6; i++) if ((await asha.send("POST", "/api/feedback", { rating: 3 })).status === 201) created++;
    assert.equal(created, 5, "at most 5 an hour per account");
    assert.equal((await h.browser().send("POST", "/api/feedback", { rating: 3 })).status, 401);
    assert.equal((await asha.send("GET", "/api/admin/feedback")).status, 403);
    const csv = await boss.send("GET", "/api/admin/feedback.csv");
    assert.match(String(csv.body), /^created_at_utc,rating/);
  } finally { await h.close(); }
});

// ---------- Observability, privacy and retention ----------

test("observability: request id is kept only when valid, health reveals nothing, one log line per request, browser reports capped and scrubbed", async () => {
  const h = await startHarness(ENV);
  try {
    const ok = await fetch(h.url + "/api/health", { headers: { "X-Request-Id": "abcdef12-3456" } });
    assert.equal(ok.headers.get("x-request-id"), "abcdef12-3456");
    const bad = await fetch(h.url + "/api/health", { headers: { "X-Request-Id": "bad id!" } });
    assert.match(String(bad.headers.get("x-request-id")), /^[0-9a-f-]{36}$/);
    const health = await ok.json() as Record<string, unknown>;
    // Anonymous visitors get ok and the database state only (no version, no collection time).
    assert.deepEqual(Object.keys(health).sort(), ["db", "ok"]);
    assert.ok(!JSON.stringify(health).includes("x".repeat(40)) && !JSON.stringify(health).includes("postgres"));

    const lines: string[] = [];
    const orig = console.log;
    console.log = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
    try { await fetch(h.url + "/api/health?token=secret-value-123", {}); await new Promise((r) => setTimeout(r, 50)); } finally { console.log = orig; }
    const line = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((x) => x?.event === "request");
    assert.ok(line, "one JSON line per request");
    assert.equal(line.route, "/api/health");
    assert.equal(line.status, 200);
    assert.ok(typeof line.ms === "number");
    assert.ok(!lines.join("\n").includes("secret-value-123"), "no query string in logs");

    const report = await h.browser().send("POST", "/api/client-errors", {
      message: "Failed for asha@x.test with key " + "Q".repeat(45) + " " + "z".repeat(900), route: "dashboard", source: "window",
    });
    assert.equal(report.status, 204);
    const row = (await h.db.query<{ message: string }>("select message from error_events where source = 'browser'"))[0];
    assert.ok(row.message.includes("[email]") && row.message.includes("[token]"), "emails and tokens are scrubbed");
    assert.ok(!row.message.includes("@") && row.message.length <= 500);

    const big = await h.browser().send("POST", "/api/client-errors", { message: "y".repeat(5000) });
    assert.equal(big.status, 413, "reports over 4 KB are refused");
  } finally { await h.close(); }
});

test("admin ids in URLs and bodies: a malformed id is a clean 404, never a server error", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    assert.equal((await boss.send("POST", "/api/admin/licences/not-a-uuid/disable", {})).status, 404);
    assert.equal((await boss.send("POST", "/api/admin/payments/revoke", { grantId: "x'; drop table users;--", reason: "r", confirmEmail: "a@b.test", confirmed: true })).status, 404);
    assert.equal((await boss.send("POST", "/api/admin/payments/refund", { grantId: 12, reference: "1", confirmEmail: "a@b.test", confirmed: true, sameAccount: true })).status, 404);
    assert.equal((await boss.send("GET", "/api/receipts/not-a-uuid")).status, 404);
    assert.equal((await boss.send("GET", "/api/admin/payments/lookup?email=nobody@x.test")).status, 404);
    assert.equal((await h.browser().send("GET", "/api/does-not-exist")).status, 404);
    assert.equal(await count(h, "select 1 from error_events"), 0, "client mistakes are not stored");
  } finally { await h.close(); }
});

test("account deletion: events and feedback go, the payment ledger stays with the person blanked", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    await india(h, asha);
    const g = await grant(boss, "asha@x.test", { plan: "basic", method: "upi", reference: "700000000001", amountPaise: 9900 });
    await asha.send("POST", "/api/feedback", { rating: 5, comment: "nice" });
    assert.equal((await asha.send("DELETE", "/api/account")).status, 204);
    const [row] = await h.db.query<{ user_id: string | null; account_email: string | null; amount_paise: number }>("select user_id, account_email, amount_paise from payment_ledger where id = $1", [g.body.ledgerId]);
    assert.equal(row.user_id, null);
    assert.equal(row.account_email, null);
    assert.equal(row.amount_paise, 9900, "money record kept");
    assert.equal(await count(h, "select 1 from feedback where comment = 'nice'"), 0);
    assert.equal(await count(h, "select 1 from analytics_events where user_id = $1", [asha.id]), 0);
  } finally { await h.close(); }
});

test("retention: analytics older than 180 days are removed, the payment ledger is never touched", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("asha@x.test");
    await india(h, asha);
    await grant(boss, "asha@x.test", { plan: "basic", method: "upi", reference: "800000000001", amountPaise: 9900 });
    await h.db.query("insert into analytics_events (user_id, name, created_at) values ($1, 'page_view', now() - interval '200 days')", [asha.id]);
    await h.db.query("insert into error_events (source, route, message, created_at) values ('server', 'x', 'old', now() - interval '31 days')");
    const counts = await runRetention(h.db);
    assert.ok(counts.analytics_events >= 1);
    assert.ok(counts.error_events >= 1);
    assert.equal(await count(h, "select 1 from payment_ledger where kind = 'grant'"), 1, "ledger kept for 8 years");
  } finally { await h.close(); }
});

test("AI: a global daily spend cap pauses AI for everyone once it is reached", async () => {
  const { llm } = fakeLlm();
  const h = await startHarness({ ...ENV, AI_DAILY_CAP_RS: "0.05" }, { llm });
  try {
    const asha = await h.user("asha@x.test");
    const out = await runAi(h.db, h.cfg, asha.id, "chat", 1, { input: 8000, output: 800 }, async () => ({ value: "ok", tokensIn: 1, tokensOut: 1 }));
    assert.deepEqual(out, { ok: false, error: "ai_paused" });
  } finally { await h.close(); }
});
