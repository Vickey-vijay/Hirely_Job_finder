import { test } from "node:test";
import assert from "node:assert/strict";
import { addJob, startHarness, type Harness } from "./harness.js";

const TG_ENV = {
  TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_BOT_USERNAME: "hirely_test_bot", TELEGRAM_WEBHOOK_SECRET: "abcdefghijklmnop1234",
  ALLOW_MOCK_PAYMENTS: "true",
};

/** A person with an active Basic plan, a Data Analyst profile, and the given settings. */
async function person(h: Harness, email: string, o: { tz?: string; telegram?: boolean; digest?: boolean; max?: number | null; roles?: string[] } = {}) {
  const p = await h.user(email, email.split("@")[0]);
  const uid = p.id;
  await h.db.query("insert into profiles (user_id) values ($1) on conflict do nothing", [uid]);
  await h.db.query(
    `update profiles set roles = $2, skills = array['SQL','Excel','Power BI'], locations = array['Chennai'], work_countries = array['IN'], home_country = 'IN',
       experience_years = 2, remote_ok = true, onboarded_at = now(), timezone = $3, max_alerts_per_day = $4,
       email_digest = $5, telegram_chat_id = $6, telegram_alerts = true where user_id = $1`,
    [uid, o.roles ?? ["Data Analyst"], o.tz ?? "Asia/Kolkata", o.max === undefined ? null : o.max, o.digest ?? true, o.telegram ? 987654 : null]);
  await h.db.query(
    `insert into subscriptions (user_id, plan, provider, provider_ref, status, current_period_start, current_period_end)
     values ($1, 'basic', 'mock', $2, 'active', now() - interval '1 day', now() + interval '29 days')`, [uid, `mock_${uid}`]);
  return p;
}

/** Sets when the person's matches were found, so the 24-hour summary window can be tested exactly. */
async function setFoundAt(h: Harness, uid: string, iso: string) {
  await h.db.query("update matches set created_at = $2 where user_id = $1", [uid, iso]);
}

test("Telegram: each qualifying match goes out on the next pass, with no daily limit by default", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "tg-default@example.com", { telegram: true });
    await addJob(h.db, { title: "Data Analyst", company: "Acme" });
    await addJob(h.db, { title: "Senior Data Analyst", company: "Beta" });
    await addJob(h.db, { title: "Data Analyst II", company: "Gamma" });
    await h.pipeline.backfillUser(p.id);

    const t0 = new Date("2026-11-14T06:00:00Z");
    assert.equal(await h.notifier.runInstant(t0), 3, "all three go out at once, no limit");
    assert.equal(h.tg.filter((c) => c.method === "sendMessage").length, 3);
    assert.equal(await h.notifier.runInstant(t0), 0, "a job is never sent twice on Telegram");
  } finally { await h.close(); }
});

test("Telegram: a daily limit applies only when the person has set one", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "tg-limit@example.com", { telegram: true, max: 1 });
    await addJob(h.db, { title: "Data Analyst", company: "A1" });
    await addJob(h.db, { title: "Data Analyst", company: "A2" });
    await h.pipeline.backfillUser(p.id);
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z")), 1, "limit of 1 is kept");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T09:00:00Z")), 0, "same local day: no more");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T19:00:00Z")), 1, "next local day (India, 00:30 on the 15th): one more");
  } finally { await h.close(); }
});

test("Telegram: a 429 from Telegram is retried after the wait it asks for, and the message still arrives", async () => {
  const h = await startHarness({ ...TG_ENV }, { telegram429: 2 });
  try {
    const p = await person(h, "tg-429@example.com", { telegram: true });
    await addJob(h.db, { title: "Data Analyst", company: "Acme" });
    await h.pipeline.backfillUser(p.id);
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z")), 1, "sent after two 429 answers");
    assert.equal(h.tg.filter((c) => c.method === "sendMessage").length, 3, "one message, three attempts");
    assert.equal(h.sleeps.filter((ms) => ms === 2000).length, 2, "waited the 2 seconds Telegram asked for, twice");
    const log = await h.db.query<{ status: string }>("select status from notifications where channel = 'telegram'");
    assert.deepEqual(log.map((r) => r.status), ["sent"], "logged once, as sent");
  } finally { await h.close(); }
});

test("Telegram: a chat is never sent faster than one message every 1.1 seconds", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "tg-pace@example.com", { telegram: true });
    await addJob(h.db, { title: "Data Analyst", company: "A1" });
    await addJob(h.db, { title: "Data Analyst", company: "A2" });
    await addJob(h.db, { title: "Data Analyst", company: "A3" });
    await h.pipeline.backfillUser(p.id);
    await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z"));
    assert.equal(h.tg.filter((c) => c.method === "sendMessage").length, 3);
    assert.equal(h.sleeps.filter((ms) => ms > 1000 && ms <= 1100).length, 2, "two waits before the second and third message");
  } finally { await h.close(); }
});

test("Summary email: one a day at 09:00 local, the new matches from the past 24 hours, with a settings link", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "digest@example.com");
    for (let i = 0; i < 12; i++) await addJob(h.db, { title: "Data Analyst", company: `Co${i}` });
    await h.pipeline.backfillUser(p.id);
    const rows = await h.db.query<{ id: string }>("select id from matches where user_id = $1 order by created_at", [p.id]);
    const total = rows.length;
    assert.ok(total >= 12, `enough matches to test the cap (${total})`);
    // All but one are found inside the window [24 h before 09:00 on 14 Nov IST, 09:00 on 14 Nov IST). One is found before it.
    await h.db.query("update matches set created_at = '2026-11-13T10:00:00Z' where user_id = $1", [p.id]);
    await h.db.query("update matches set created_at = '2026-11-13T02:00:00Z' where id = $1", [rows[0].id]);
    const inWindow = total - 1;

    // 08:59 IST is too early.
    await h.notifier.runDigests(new Date("2026-11-14T03:29:00Z"));
    assert.equal(h.mails.filter((m) => m.to === "digest@example.com").length, 0);

    // 09:01 IST: one email. Ten are listed; the rest are a line pointing to the dashboard.
    await h.notifier.runDigests(new Date("2026-11-14T03:31:00Z"));
    const sent = h.mails.filter((m) => m.to === "digest@example.com");
    assert.equal(sent.length, 1, "one email");
    assert.ok(sent[0].subject.startsWith(`${inWindow} new matches today`), `subject counts only the window: ${sent[0].subject}`);
    assert.ok(sent[0].text.includes(`and ${inWindow - 10} more in your dashboard`), "the list is capped and says how many more");
    assert.match(sent[0].text, /Settings/, "has a link to change or turn off the summary");

    // Later the same day: no second email.
    await h.notifier.runDigests(new Date("2026-11-14T06:00:00Z"));
    assert.equal(h.mails.filter((m) => m.to === "digest@example.com").length, 1);

    // Next day with no new match in its window: nothing is sent.
    await h.notifier.runDigests(new Date("2026-11-15T03:31:00Z"));
    assert.equal(h.mails.filter((m) => m.to === "digest@example.com").length, 1, "no new match: no email");

    // Two matches found on 15 Nov: the summary for 16 Nov lists exactly those two.
    await h.db.query("update matches set created_at = '2026-11-15T10:00:00Z' where id = any($1::uuid[])", [[rows[1].id, rows[2].id]]);
    await h.notifier.runDigests(new Date("2026-11-16T03:31:00Z"));
    const third = h.mails.filter((m) => m.to === "digest@example.com");
    assert.equal(third.length, 2);
    assert.ok(third[1].subject.startsWith("2 new matches today"), third[1].subject);
  } finally { await h.close(); }
});

test("Summary email: a person with no new matches gets nothing", async () => {
  const h = await startHarness(TG_ENV);
  try {
    await person(h, "quiet@example.com");
    await h.notifier.runDigests(new Date("2026-11-14T03:31:00Z"));
    await h.notifier.runDigests(new Date("2026-11-15T03:31:00Z"));
    assert.equal(h.mails.filter((m) => m.to === "quiet@example.com").length, 0);
  } finally { await h.close(); }
});

test("Summary email: off when the person turns it off", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "off@example.com", { digest: false });
    await addJob(h.db, { title: "Data Analyst", company: "Acme" });
    await h.pipeline.backfillUser(p.id);
    await setFoundAt(h, p.id, "2026-11-13T10:00:00Z");
    await h.notifier.runDigests(new Date("2026-11-14T03:31:00Z"));
    assert.equal(h.mails.filter((m) => m.to === "off@example.com").length, 0);
  } finally { await h.close(); }
});

test("alerts: a job with unknown location is shown but never alerted", async () => {
  const h = await startHarness(TG_ENV);
  try {
    const p = await person(h, "unknown@example.com", { telegram: true });
    await addJob(h.db, { title: "Data Analyst", company: "Mystery", location: "Remote", countries: [], scope: "unknown" });
    await h.pipeline.backfillUser(p.id);
    const stored = await h.db.query("select 1 from matches where user_id = $1", [p.id]);
    assert.equal(stored.length, 1, "stored, so it can be shown on the dashboard");
    assert.equal(await h.notifier.runInstant(new Date("2026-11-14T06:00:00Z")), 0);
    await setFoundAt(h, p.id, "2026-11-13T10:00:00Z");
    await h.notifier.runDigests(new Date("2026-11-14T03:31:00Z"));
    assert.equal(h.tg.length, 0);
    assert.equal(h.mails.filter((m) => m.to === "unknown@example.com").length, 0, "not in the summary either");
  } finally { await h.close(); }
});
