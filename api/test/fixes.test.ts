import { test } from "node:test";
import assert from "node:assert/strict";
import { addJob, startHarness, type Harness, type Person } from "./harness.js";
import { isPlanId } from "../src/plans.js";
import { safeJobUrl } from "../src/sources.js";
import { displayNameFromEmail } from "../src/store.js";
import { grantAccess, MoneyError, refundGrant } from "../src/launch/money.js";
import { createBatch } from "../src/launch/licences.js";

/** Regression tests for the launch review fixes. Each test names the finding it covers. */

const ADMIN = "boss@hirely.test";
const ENV = { ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" };
const MANUAL_ENV = {
  ...ENV, PAY_WHATSAPP: "919876543210", PAY_UPI_ID: "founder@okaxis", PAYEE_LEGAL_NAME: "Test Founder",
  BUSINESS_ADDRESS: "1 Test Road, Chennai", CONTACT_EMAIL: "help@hirely.test", GRIEVANCE_NAME: "Test Officer",
};
const RESUME = "Asha Rao\nChennai, Tamil Nadu, India\n\nEXPERIENCE\nSenior Data Analyst | Acme | Jan 2019 - Mar 2022\n- Built SQL reporting.\n\nEDUCATION\nB.Tech, Anna University, 2014 - 2018\n\nSKILLS\nSQL, Excel, Power BI\n";

async function india(h: Harness, p: Person) {
  await h.db.query("insert into profiles (user_id, home_country) values ($1, 'IN') on conflict (user_id) do update set home_country = 'IN'", [p.id]);
}
const grant = (admin: Person, email: string, body: Record<string, unknown>) =>
  admin.send("POST", "/api/admin/payments/grant", { email, confirmEmail: email, confirmed: true, ...body });
const refundBody = (admin: Person, grantId: string, email: string, reference: string) =>
  admin.send("POST", "/api/admin/payments/refund", { grantId, reference, note: "", confirmEmail: email, confirmed: true, sameAccount: true });

// ---------- Job housekeeping must not delete a job someone was matched to (data integrity, high) ----------

test("housekeeping keeps a closed job that a person was matched to, and still deletes one nobody matched", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("matched@x.test");
    const kept = await addJob(h.db, { title: "Data Analyst", company: "Kept Co" });
    const gone = await addJob(h.db, { title: "Data Analyst", company: "Gone Co" });
    await h.db.query("update jobs set active = false, last_seen_at = now() - interval '31 days' where id = any($1::uuid[])", [[kept, gone]]);
    await h.db.query("insert into matches (user_id, job_id, score, reasons) values ($1, $2, 8, '{}')", [p.id, kept]);
    for (let i = 0; i < 10; i++) await h.pipeline.tick(); // housekeeping runs on every tenth tick
    const left = (await h.db.query<{ id: string }>("select id from jobs where id = any($1::uuid[])", [[kept, gone]])).map((r) => r.id);
    assert.deepEqual(left, [kept]);
    assert.equal((await h.db.query("select 1 from matches where job_id = $1", [kept])).length, 1, "the match survives");
  } finally { await h.close(); }
});

// ---------- Rejected resume files must not use up the daily allowance (medium) ----------

test("rejected resume files do not use up the daily upload allowance", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("upload@x.test");
    for (let i = 0; i < 6; i++) {
      const bad = await p.upload("/api/profile/resume", "wrong_type.png", "not a resume");
      assert.equal(bad.status, 400, `bad file ${i + 1} is refused as a file, not as a limit`);
      assert.equal(bad.body.error, "unsupported_file");
    }
    const good = await p.upload("/api/profile/resume", "resume.txt", RESUME);
    assert.equal(good.status, 200, "a valid resume still gets through after six rejected files");
    assert.equal(good.body.error, undefined);
    const count = await h.db.query<{ n: string }>("select count(*)::text as n from resume_uploads where user_id = $1", [p.id]);
    assert.equal(Number(count[0].n), 1, "only the successful read is counted");
  } finally { await h.close(); }
});

// ---------- Prototype keys are not plans (low, reproduced) ----------

test("prototype keys such as constructor are not plans, at the checkout route, the grant and the licence batch", async () => {
  const h = await startHarness(ENV);
  try {
    assert.equal(isPlanId("constructor"), false);
    assert.equal(isPlanId("__proto__"), false);
    assert.equal(isPlanId("toString"), false);
    assert.equal(isPlanId("basic"), true);
    assert.equal(isPlanId("plus"), true);

    const asha = await h.user("proto@x.test");
    const r = await asha.send("POST", "/api/billing/checkout", { plan: "constructor" });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, "invalid_plan");
    assert.equal((await h.db.query("select 1 from subscriptions where user_id = $1", [asha.id])).length, 0, "no subscription row is written");

    await assert.rejects(grantAccess(h.db, {
      userId: asha.id, product: "constructor" as never, method: "free", amountPaise: 0, source: "admin", adminEmail: ADMIN,
    }), (e: unknown) => e instanceof MoneyError && e.code === "invalid_product");

    await assert.rejects(createBatch(h.db, {
      adminEmail: ADMIN, plan: "constructor" as never, days: 30, credits: 0, redeemBy: new Date(Date.now() + 86_400_000), labels: ["a"],
    }), (e: unknown) => e instanceof MoneyError && e.code === "invalid_plan");
  } finally { await h.close(); }
});

// ---------- Job apply links: only http and https (medium, stored XSS vector) ----------

test("job apply links keep only http and https; anything else becomes an empty link", () => {
  assert.equal(safeJobUrl("javascript:alert(document.cookie)"), "");
  assert.equal(safeJobUrl("JavaScript:alert(1)"), "");
  assert.equal(safeJobUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeJobUrl("vbscript:msgbox(1)"), "");
  assert.equal(safeJobUrl("not a url"), "");
  assert.equal(safeJobUrl(undefined), "");
  assert.equal(safeJobUrl(42), "");
  assert.equal(safeJobUrl("https://boards.example.test/jobs/1"), "https://boards.example.test/jobs/1");
  assert.equal(safeJobUrl("  http://boards.example.test/jobs/2 "), "http://boards.example.test/jobs/2");
});

// ---------- AI credit pack needs an active plan, on the server too (medium) ----------

test("an AI credit pack is refused without an active Basic or Plus plan, both when ordering and when granting", async () => {
  const h = await startHarness(MANUAL_ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("pack@x.test");
    await india(h, asha);

    const order = await asha.send("POST", "/api/manual-pay/orders", { product: "pack" });
    assert.equal(order.status, 409);
    assert.equal(order.body.error, "pack_needs_plan");

    const admin = await grant(boss, "pack@x.test", { pack: true, method: "upi", reference: "700000000001", amountPaise: 49900 });
    assert.equal(admin.status, 409);
    assert.equal(admin.body.error, "pack_needs_plan");

    // With a plan, the same pack purchase is allowed.
    const plan = await grant(boss, "pack@x.test", { plan: "basic", method: "free", amountPaise: 0, days: 30 });
    assert.equal(plan.status, 201);
    const ok = await grant(boss, "pack@x.test", { pack: true, method: "upi", reference: "700000000002", amountPaise: 49900 });
    assert.equal(ok.status, 201);
  } finally { await h.close(); }
});

// ---------- The WhatsApp link carries no email, only the order code (medium, personal data in a URL) ----------

test("the WhatsApp payment link carries the order code and no email address", async () => {
  const h = await startHarness(MANUAL_ENV);
  try {
    const asha = await h.user("wa.privacy@x.test");
    await india(h, asha);
    const r = await asha.send("POST", "/api/manual-pay/orders", { product: "basic" });
    assert.equal(r.status, 201);
    const decoded = decodeURIComponent(r.body.whatsappUrl);
    assert.ok(decoded.includes(r.body.code), "the order code is in the message");
    assert.ok(!decoded.includes("wa.privacy@x.test"), "the email is not in the link");
    assert.ok(!decoded.includes("@"), "no email-shaped text at all in the link");
    assert.ok(!decoded.toLowerCase().includes("account email"));
  } finally { await h.close(); }
});

// ---------- Refunds: a reused reference is a clean 409; an account that was deleted cannot be refunded (medium) ----------

test("a refund with a reference already used by another payment is a clean 409, not a 500", async () => {
  const h = await startHarness(MANUAL_ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("ref1@x.test");
    const ben = await h.user("ref2@x.test");
    await india(h, asha); await india(h, ben);
    const g1 = await grant(boss, "ref1@x.test", { plan: "basic", method: "upi", reference: "500000000001", amountPaise: 9900 });
    await grant(boss, "ref2@x.test", { plan: "basic", method: "upi", reference: "500000000002", amountPaise: 9900 });
    const r = await refundBody(boss, g1.body.ledgerId, "ref1@x.test", "500000000002");
    assert.equal(r.status, 409);
    assert.equal(r.body.error, "duplicate_reference");
    assert.equal((await h.db.query("select 1 from payment_ledger where grant_id = $1 and kind = 'refund'", [g1.body.ledgerId])).length, 0, "no refund row was written");
  } finally { await h.close(); }
});

test("after account deletion the ledger refund is refused: no credit-use check is possible, and an empty confirmEmail never passes", async () => {
  const h = await startHarness(MANUAL_ENV);
  try {
    const boss = await h.user(ADMIN);
    const asha = await h.user("deleted@x.test");
    await india(h, asha);
    const g = await grant(boss, "deleted@x.test", { plan: "basic", method: "upi", reference: "600000000001", amountPaise: 9900 });
    assert.equal(g.status, 201);
    const del = await asha.send("DELETE", "/api/account");
    assert.equal(del.status, 204);

    const emptyConfirm = await boss.send("POST", "/api/admin/payments/refund", { grantId: g.body.ledgerId, reference: "600000000002", note: "", confirmEmail: "", confirmed: true, sameAccount: true });
    assert.equal(emptyConfirm.status, 400, "an empty email cannot confirm a refund");
    assert.equal(emptyConfirm.body.error, "confirmation_required");

    await assert.rejects(refundGrant(h.db, g.body.ledgerId, { adminEmail: ADMIN, reference: "600000000003", note: "" }),
      (e: unknown) => e instanceof MoneyError && e.code === "refund_account_deleted");
  } finally { await h.close(); }
});

// ---------- Public health: no version or collection time for anonymous visitors (low) ----------

test("the public health check says ok and the database state only", async () => {
  const h = await startHarness(ENV);
  try {
    const r = await h.browser().send("GET", "/api/health");
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.db, "ok");
    assert.equal("version" in r.body, false);
    assert.equal("lastCollectionAt" in r.body, false);
  } finally { await h.close(); }
});

// ---------- Display name from email: no raw digits or punctuation (low) ----------

test("a starting display name is letters only, and never the raw handle", () => {
  assert.equal(displayNameFromEmail("qa.user.1796491157@example.test"), "qa user");
  assert.equal(displayNameFromEmail("asha.rao@x.test"), "asha rao");
  assert.equal(displayNameFromEmail("1234567@x.test"), "Friend");
  assert.equal(displayNameFromEmail("a@x.test"), "Friend");
});

// ---------- Active users: only people with analytics on, only the last 30 days (medium) ----------

test("admin active users skip people who switched analytics off and events older than 30 days", async () => {
  const h = await startHarness(ENV);
  try {
    const boss = await h.user(ADMIN);
    const on = await h.user("active.on@x.test");
    const off = await h.user("active.off@x.test");
    const old = await h.user("active.old@x.test");
    // Sign-in writes its own "signup" event, so clear those first and control every event this test counts.
    await h.db.query("delete from analytics_events");
    await h.db.query("update users set analytics_off = true where id = $1", [off.id]);
    await h.db.query("insert into analytics_events (user_id, name) values ($1, 'page_view'), ($2, 'page_view')", [on.id, off.id]);
    await h.db.query("insert into analytics_events (user_id, name, created_at) values ($1, 'page_view', now() - interval '40 days')", [old.id]);
    const r = await boss.send("GET", "/api/admin/analytics");
    assert.equal(r.status, 200);
    assert.equal(r.body.active.dau, 1, "only the person with analytics on and a recent event");
    assert.equal(r.body.active.wau, 1);
    assert.equal(r.body.active.mau, 1);
  } finally { await h.close(); }
});
