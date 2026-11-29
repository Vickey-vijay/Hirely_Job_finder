import { test } from "node:test";
import assert from "node:assert/strict";
import { addJob, startHarness, type Harness } from "./harness.js";

const TG_ENV = {
  TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_BOT_USERNAME: "hirely_test_bot", TELEGRAM_WEBHOOK_SECRET: "abcdefghijklmnop1234",
  ALLOW_MOCK_PAYMENTS: "true",
};

/** A person with an active Basic plan, a Data Analyst profile, and the given settings. */
async function person(h: Harness, email: string, o: { tz?: string; telegram?: boolean; email?: boolean; max?: number; roles?: string[] } = {}) {
  const p = await h.user(email, email.split("@")[0]);
  const uid = p.id;
  await h.db.query("insert into profiles (user_id) values ($1) on conflict do nothing", [uid]);
  await h.db.query(
    `update profiles set roles = $2, skills = array['SQL','Excel','Power BI'], locations = array['Chennai'], work_countries = array['IN'], home_country = 'IN',
       experience_years = 2, remote_ok = true, onboarded_at = now(), timezone = $3, max_alerts_per_day = $4,
       email_instant = $5, email_digest = true, telegram_chat_id = $6, telegram_alerts = true where user_id = $1`,
    [uid, o.roles ?? ["Data Analyst"], o.tz ?? "Asia/Kolkata", o.max ?? 5, o.email ?? true, o.telegram ? 987654 : null]);
  await h.db.query(
    `insert into subscriptions (user_id, plan, provider, provider_ref, status, current_period_start, current_period_end)
     values ($1, 'basic', 'mock', $2, 'active', now() - interval '1 day', now() + interval '29 days')`, [uid, `mock_${uid}`]);
  return p;
}

test("alerts: Telegram goes at once; email is bundled, at most one every 2 hours", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "bundle@example.com", { telegram: true, email: true });
    await addJob(h.db, { title: "Data Analyst", company: "Acme" });
    await addJob(h.db, { title: "Senior Data Analyst", company: "Beta" });
    await h.pipeline.backfillUser(p.id);

    const t0 = new Date("2026-11-14T06:00:00Z");
    const sentTg = await h.notifier.runInstant(t0);
    assert.ok(sentTg >= 1, `telegram sent ${sentTg}`);
    assert.equal(h.tg.filter((c) => c.method === "sendMessage").length, sentTg);

    assert.equal(await h.notifier.runEmailBundles(t0), 2, "both jobs in one email");
    assert.equal(h.mails.filter((m) => m.to === "bundle@example.com").length, 1, "one bundled email");

    await addJob(h.db, { title: "Data Analyst II", company: "Gamma" });
    await h.pipeline.backfillUser(p.id);
    await h.notifier.runInstant(new Date(t0.getTime() + 30 * 60_000));
    assert.equal(await h.notifier.runEmailBundles(new Date(t0.getTime() + 30 * 60_000)), 0, "within 2 hours: no email");

    const later = new Date(t0.getTime() + 121 * 60_000);
    assert.equal(await h.notifier.runEmailBundles(later), 1, "after 2 hours: the new job only");
    assert.equal(h.mails.filter((m) => m.to === "bundle@example.com").length, 2);
  } finally { await h.close(); }
});

test("alerts: a job with unknown location is shown but never alerted", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "unknown@example.com", { telegram: true, email: true });
    await addJob(h.db, { title: "Data Analyst", company: "Mystery", location: "Remote", countries: [], scope: "unknown" });
    await h.pipeline.backfillUser(p.id);
    const stored = await h.db.query("select 1 from matches where user_id = $1", [p.id]);
    assert.equal(stored.length, 1, "stored, so it can be shown on the dashboard");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z")), 0);
    assert.equal(await h.notifier.runEmailBundles(new Date("2026-11-14T06:00:00Z")), 0);
    assert.equal(h.tg.length, 0);
  } finally { await h.close(); }
});

test("alerts: the daily limit counts the person's own local day", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "cap@example.com", { telegram: true, email: false, max: 1 });
    await addJob(h.db, { title: "Data Analyst", company: "A1" });
    await addJob(h.db, { title: "Data Analyst", company: "A2" });
    await h.pipeline.backfillUser(p.id);
    const first = await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z"));
    assert.equal(first, 1, "limit of 1 is kept");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T09:00:00Z")), 0, "same local day: no more");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T19:00:00Z")), 1, "next local day (India, 00:30 on the 15th): one more");
  } finally { await h.close(); }
});

test("alerts: morning summary at 09:00 in the person's own time zone", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const ny = await person(h, "newyork@example.com", { tz: "America/New_York", email: true });
    const job = await addJob(h.db, { title: "Data Analyst", company: "Yday" });
    // Yesterday in New York: 10:00 local on 13 November, which is 15:00 UTC.
    await h.db.query("insert into matches (user_id, job_id, score, reasons, created_at) values ($1, $2, 8, '{}', '2026-11-13T15:00:00Z')", [ny.id, job]);
    await h.notifier.runDigests(new Date("2026-11-14T13:59:00Z")); // 08:59 in New York: too early
    assert.equal(h.mails.filter((m) => m.to === "newyork@example.com").length, 0);
    await h.notifier.runDigests(new Date("2026-11-14T14:01:00Z")); // 09:01 in New York
    assert.equal(h.mails.filter((m) => m.to === "newyork@example.com").length, 1);
    await h.notifier.runDigests(new Date("2026-11-14T15:00:00Z")); // already sent today
    assert.equal(h.mails.filter((m) => m.to === "newyork@example.com").length, 1);
  } finally { await h.close(); }
});

test("alerts: nothing is sent to someone who has paused alerts", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "paused@example.com", { telegram: true, email: true });
    await h.db.query("update profiles set alerts_paused = true where user_id = $1", [p.id]);
    await addJob(h.db, { title: "Data Analyst", company: "P" });
    await h.pipeline.backfillUser(p.id);
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z")), 0);
    assert.equal(await h.notifier.runEmailBundles(new Date("2026-11-14T06:00:00Z")), 0);
  } finally { await h.close(); }
});
