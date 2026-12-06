import { test } from "node:test";
import assert from "node:assert/strict";
import { startHarness, addJob, type Harness, type Person } from "./harness.js";
import { runAi, MAX_CONCURRENT_AI_PER_USER } from "../src/ai-run.js";
import type { Llm, ModelCall } from "../src/llm.js";

/** Money and concurrency fixes: revoke ends trial AI credits, parallel tailors are charged once, AI calls per person are capped. */

const ADMIN = "boss@hirely.test";
const RESUME = "Asha Rao\nChennai, Tamil Nadu, India\n\nEXPERIENCE\nData Analyst | Acme | 2019 - 2022\n- Built SQL reports.\n\nSKILLS\nSQL, Excel";
const TAILORED = "Asha Rao\nChennai, India\n\nEXPERIENCE\nData Analyst | Acme | 2019 - 2022\n- Built SQL reports.\n\nSKILLS\nSQL\n\nGAPS TO CHECK\n- None found";
const TAILOR_CREDITS = 4; // the tailor cost in plans.ts / routes (creditCosts.tailor)

async function subscribed(h: Harness, p: Person, resume: string) {
  const plan = await p.send("POST", "/api/billing/checkout", { plan: "basic" });
  assert.equal(plan.status, 200, JSON.stringify(plan.body));
  assert.equal((await p.send("POST", "/api/billing/confirm", { ref: plan.body.ref })).status, 200);
  const up = await p.upload("/api/profile/resume", "resume.txt", resume);
  assert.equal(up.status, 200, JSON.stringify(up.body));
  await h.db.query("update profiles set onboarded_at = now() where user_id = $1", [p.id]);
}

/** UPI grants are for people whose home country is India (the launch rule). */
async function india(h: Harness, p: Person) {
  await h.db.query("insert into profiles (user_id, home_country) values ($1, 'IN') on conflict (user_id) do update set home_country = 'IN'", [p.id]);
}

async function waitFor(cond: () => boolean, ms = 5000) {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 5));
  }
}

test("revoking an admin Basic grant ends the trial AI credits as well", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" });
  try {
    const boss = await h.user(ADMIN);
    const a = await h.user("asha@example.com");
    await india(h, a);
    const g = await boss.send("POST", "/api/admin/payments/grant", { email: a.email, confirmEmail: a.email, confirmed: true, plan: "basic", method: "upi", amountPaise: 9900, reference: "123456789012", days: 30 });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const liveTrial = async () => Number((await h.db.query<{ n: string }>("select count(*)::text as n from credit_grants where user_id = $1 and source = 'trial' and expires_at > now()", [a.id]))[0].n);
    assert.equal(await liveTrial(), 1, "the Basic grant gives the trial credits");

    const r = await boss.send("POST", "/api/admin/payments/revoke", { grantId: g.body.ledgerId, confirmEmail: a.email, confirmed: true, reason: "test revoke" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await liveTrial(), 0, "after the revoke no trial credits can be spent");
  } finally { await h.close(); }
});

test("revoking Basic keeps the trial when the person still has another live Basic plan", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" });
  try {
    const boss = await h.user(ADMIN);
    const a = await h.user("bala@example.com");
    await india(h, a);
    const first = await boss.send("POST", "/api/admin/payments/grant", { email: a.email, confirmEmail: a.email, confirmed: true, plan: "basic", method: "upi", amountPaise: 9900, reference: "111122223333", days: 30 });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    // A second live Basic plan from another grant (a different subscription), which must survive the revoke.
    await h.db.query("insert into subscriptions (user_id, plan, provider, provider_ref, status, current_period_start, current_period_end) values ($1, 'basic', 'manual', 'manual:other', 'active', now(), now() + interval '30 days')", [a.id]);
    const r = await boss.send("POST", "/api/admin/payments/revoke", { grantId: first.body.ledgerId, confirmEmail: a.email, confirmed: true, reason: "test" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const live = Number((await h.db.query<{ n: string }>("select count(*)::text as n from credit_grants where user_id = $1 and source = 'trial' and expires_at > now()", [a.id]))[0].n);
    assert.equal(live, 1, "the trial stays while another Basic plan is live");
  } finally { await h.close(); }
});

test("two tailor requests for the same match at the same time: one is refused before any charge", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let modelCalls = 0;
  const llm: Llm = {
    async complete(_call: ModelCall) {
      if (_call.system.startsWith("You read one resume")) return { text: "{}", tokensIn: 10, tokensOut: 5 }; // the upload-time read is not the feature under test
      modelCalls++;
      await gate; // hold the first request inside the model call
      return { text: TAILORED + "\n" + "x".repeat(200), tokensIn: 1000, tokensOut: 300 };
    },
  };
  const h = await startHarness({ ALLOW_MOCK_PAYMENTS: "true", ANTHROPIC_API_KEY: "test-key" }, { llm });
  try {
    const a = await h.user("asha@example.com", "Asha Rao");
    await subscribed(h, a, RESUME);
    const jobId = await addJob(h.db, { title: "Data Analyst", company: "Acme", description: "SQL role." });
    await h.db.query("insert into matches (user_id, job_id, score, reasons) values ($1, $2, 8, '{}')", [a.id, jobId]);
    const mid = (await h.db.query<{ id: string }>("select id from matches where user_id = $1", [a.id]))[0].id;

    const first = a.send("POST", `/api/matches/${mid}/tailor`, {});
    await waitFor(() => modelCalls === 1);
    const second = await a.send("POST", `/api/matches/${mid}/tailor`, {});
    assert.equal(second.status, 409, JSON.stringify(second.body));
    assert.equal(second.body.error, "tailor_in_progress");

    release();
    const done = await first;
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(modelCalls, 1, "one model call for the two requests");
    const used = Number((await h.db.query<{ n: string }>("select coalesce(sum(used), 0)::text as n from credit_grants where user_id = $1", [a.id]))[0].n);
    assert.equal(used, TAILOR_CREDITS, "the person is charged once");
  } finally { release(); await h.close(); }
});

test("no more than three AI calls per person run at once; the fourth is refused before any credit is taken", async () => {
  assert.equal(MAX_CONCURRENT_AI_PER_USER, 3);
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const h = await startHarness({ ALLOW_MOCK_PAYMENTS: "true" });
  try {
    const a = await h.user("asha@example.com");
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', 50, now() + interval '30 days', 'test-pack')", [a.id]);
    let started = 0;
    const run = () => runAi(h.db, h.cfg, a.id, "chat", 1, { input: 1000, output: 300 }, async () => {
      started++;
      await gate;
      return { value: "ok", tokensIn: 100, tokensOut: 50 };
    });
    const running = [run(), run(), run()];
    await waitFor(() => started === 3);

    const fourth = await run();
    assert.deepEqual(fourth, { ok: false, error: "rate_limited" });
    release();
    const results = await Promise.all(running);
    assert.ok(results.every((r) => r.ok), JSON.stringify(results));
    const used = Number((await h.db.query<{ n: string }>("select coalesce(sum(used), 0)::text as n from credit_grants where user_id = $1", [a.id]))[0].n);
    assert.equal(used, 3, "only the three calls that ran took credits");
  } finally { release(); await h.close(); }
});

test("admin can pause a person's alerts and delete a person, with the email typed and no trace in the audit log", async () => {
  const h = await startHarness({ ADMIN_EMAILS: ADMIN, ALLOW_MOCK_PAYMENTS: "false" });
  try {
    const boss = await h.user(ADMIN);
    const a = await h.user("asha@example.com");
    await h.db.query("insert into profiles (user_id) values ($1) on conflict do nothing", [a.id]);

    const nobody = await a.send("DELETE", `/api/admin/users/${boss.id}`, { confirmEmail: ADMIN });
    assert.equal(nobody.status, 403, "a non-admin cannot delete anyone");

    const pause = await boss.send("PATCH", `/api/admin/users/${a.id}/alerts`, { paused: true });
    assert.equal(pause.status, 200, JSON.stringify(pause.body));
    assert.equal((await h.db.query<{ p: boolean }>("select alerts_paused as p from profiles where user_id = $1", [a.id]))[0].p, true);

    const self = await boss.send("DELETE", `/api/admin/users/${boss.id}`, { confirmEmail: ADMIN });
    assert.equal(self.status, 403, "an admin account is never deleted here");
    assert.equal(self.body.error, "cannot_delete_admin");

    const wrong = await boss.send("DELETE", `/api/admin/users/${a.id}`, { confirmEmail: "other@example.com" });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error, "confirm_email_mismatch");

    const ok = await boss.send("DELETE", `/api/admin/users/${a.id}`, { confirmEmail: a.email });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await h.db.query("select 1 from users where id = $1", [a.id])).length, 0);
    const audit = await h.db.query<{ target: string; after_state: unknown }>("select target, after_state from admin_audit where action = 'user_deleted'");
    assert.equal(audit.length, 1);
    assert.ok(!JSON.stringify(audit).includes("asha@example.com"), "the audit log keeps no email");
  } finally { await h.close(); }
});
