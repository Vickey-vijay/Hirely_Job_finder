import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, balance, grantPlanCredits, markPackPaid, release, reserveBudget, ceilingPaise, summary } from "../src/credits.js";
import { startHarness, type Harness } from "./harness.js";

const MOCK = { ALLOW_MOCK_PAYMENTS: "true" };

async function withHarness(fn: (h: Harness) => Promise<void>, env: Record<string, string> = MOCK) {
  const h = await startHarness(env);
  try { await fn(h); } finally { await h.close(); }
}

const userId = async (h: Harness, email: string) => (await h.db.query<{ id: string }>("insert into users (email, name) values ($1, 'T') returning id", [email]))[0].id;

test("credits: parallel requests cannot overspend (25 racers, 10 credits, exactly 10 win)", async () => {
  await withHarness(async (h) => {
    const id = await userId(h, "race@example.com");
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'trial', 10, now() + interval '1 day', 'race')", [id]);
    const results = await Promise.all(Array.from({ length: 25 }, () => allocate(h.db, id, 1)));
    const won = results.filter((r) => r !== null).length;
    assert.equal(won, 10, `winners ${won}`);
    const g = (await h.db.query<{ used: number; amount: number }>("select used, amount from credit_grants where user_id = $1", [id]))[0];
    assert.equal(g.used, 10);
    assert.ok(g.used <= g.amount);
    assert.equal(await balance(h.db, id), 0);
  });
});

test("credits: a request for more than is left reserves nothing; a release gives credits back", async () => {
  await withHarness(async (h) => {
    const id = await userId(h, "need@example.com");
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'trial', 4, now() + interval '1 day', 'a')", [id]);
    assert.equal(await allocate(h.db, id, 5), null);
    assert.equal(await balance(h.db, id), 4, "nothing taken by the failed request");
    const got = await allocate(h.db, id, 3);
    assert.ok(got);
    assert.equal(await balance(h.db, id), 1);
    await release(h.db, got!);
    assert.equal(await balance(h.db, id), 4);
  });
});

test("credits: spent soonest-expiring first", async () => {
  await withHarness(async (h) => {
    const id = await userId(h, "order@example.com");
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', 10, now() + interval '80 days', 'late'), ($1, 'plus_month', 3, now() + interval '5 days', 'soon')", [id]);
    await allocate(h.db, id, 4);
    const rows = await h.db.query<{ order_id: string; used: number }>("select order_id, used from credit_grants where user_id = $1 order by order_id", [id]);
    assert.deepEqual(rows, [{ order_id: "late", used: 1 }, { order_id: "soon", used: 3 }]);
  });
});

test("credits: Basic gives 20 trial credits once; Plus gives 50 each billing month", async () => {
  await withHarness(async (h) => {
    const id = await userId(h, "grants@example.com");
    const sub = { id: "sub_1", user_id: id, plan: "basic", status: "active", current_period_start: new Date(), current_period_end: new Date(Date.now() + 30 * 86400000) };
    await grantPlanCredits(h.db, sub);
    await grantPlanCredits(h.db, sub); // a second activation must not add again
    assert.equal(await balance(h.db, id), 20);
    const plus = { ...sub, id: "sub_2", plan: "plus" };
    await grantPlanCredits(h.db, plus);
    assert.equal(await balance(h.db, id), 70);
    await grantPlanCredits(h.db, plus);
    assert.equal(await balance(h.db, id), 70, "same billing month: once");
    const s = await summary(h.db, id);
    assert.equal(s.remaining, 70);
    assert.ok(s.nearestExpiry);
  });
});

test("packs: a paid order grants 500 credits once, however many times it is confirmed", async () => {
  await withHarness(async (h) => {
    const me = await h.user("pack@example.com");
    // Mock payments (development): start a Basic plan and confirm it, so the pack needs no real payment.
    const plan = await me.send("POST", "/api/billing/checkout", { plan: "basic" });
    assert.equal(plan.status, 200);
    assert.equal((await me.send("POST", "/api/billing/confirm", { ref: plan.body.ref })).status, 200);

    const pack1 = await me.send("POST", "/api/credits/pack/checkout", {});
    assert.equal(pack1.status, 200, JSON.stringify(pack1.body));
    assert.equal(pack1.body.amountPaise, 49900);
    const confirm1 = await me.send("POST", "/api/credits/pack/confirm", { ref: pack1.body.ref });
    assert.equal(confirm1.status, 200, JSON.stringify(confirm1.body));
    const again = await me.send("POST", "/api/credits/pack/confirm", { ref: pack1.body.ref });
    assert.equal(again.status, 200);
    const s = (await me.send("GET", "/api/credits")).body;
    const packs = s.grants.filter((g: { source: string }) => g.source === "pack");
    assert.equal(packs.length, 1, "one pack grant");
    assert.equal(packs[0].amount, 500);
    assert.equal((await h.db.query("select id from payments where amount_paise = 49900")).length, 1, "one payment");
  });
});

test("packs: a pack needs an active plan, and the balance cannot go above 1,500", async () => {
  await withHarness(async (h) => {
    const me = await h.user("cap@example.com");
    assert.equal((await me.send("POST", "/api/credits/pack/checkout", {})).body.error, "plan_required");
    await me.send("POST", "/api/billing/checkout", { plan: "basic" });
    const sub = await h.db.query<{ provider_ref: string }>("select provider_ref from subscriptions where status = 'created' limit 1");
    await me.send("POST", "/api/billing/confirm", { ref: sub[0].provider_ref });
    const uid = (await h.db.query<{ id: string }>("select id from users where email = 'cap@example.com'"))[0].id;
    // Two packs fit (1,000). A third (1,500 + 500 would be 1,500 if one were already there) is fine up to the cap.
    for (let i = 0; i < 2; i++) {
      const c = await me.send("POST", "/api/credits/pack/checkout", {});
      assert.equal(c.status, 200);
      await me.send("POST", "/api/credits/pack/confirm", { ref: c.body.ref });
    }
    assert.equal(await h.db.query("select 1 from credit_grants where user_id = $1 and source = 'pack'", [uid]).then((r) => r.length), 2);
    // Force the balance near the cap: a third pack would take it to 1,500 + 500 - used... simulate a large balance.
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', 500, now() + interval '90 days', 'bulk')", [uid]);
    const refused = await me.send("POST", "/api/credits/pack/checkout", {});
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "pack_cap");
  });
});

test("packs: a second pack moves the first pack's unused credits to the new 90-day date", async () => {
  await withHarness(async (h) => {
    const id = await userId(h, "moves@example.com");
    await h.db.query("insert into credit_grants (user_id, source, amount, expires_at, order_id) values ($1, 'pack', 500, now() + interval '10 days', 'old')", [id]);
    await h.db.query("insert into credit_orders (user_id, provider_ref, amount_paise) values ($1, 'mock_new', 49900)", [id]);
    assert.equal(await markPackPaid(h.db, "mock_new", { id: "p1", amountPaise: 49900 }), true);
    const rows = await h.db.query<{ order_id: string; expires_at: Date }>("select order_id, expires_at from credit_grants where user_id = $1 order by order_id", [id]);
    const old = rows.find((r) => r.order_id === "old")!;
    const neu = rows.find((r) => r.order_id === "mock_new")!;
    assert.equal(new Date(old.expires_at).getTime(), new Date(neu.expires_at).getTime());
    assert.equal(await markPackPaid(h.db, "unknown_ref", null), false, "not a pack order");
  });
});

test("budget: the monthly ceiling is one conditional update, and it refuses when full", async () => {
  await withHarness(async (h) => {
    const ceiling = await ceilingPaise(h.db); // Rs 500 with nobody holding credits
    assert.equal(ceiling, 50_000);
    assert.equal(await reserveBudget(h.db, "2026-11", 30_000, ceiling), true);
    assert.equal(await reserveBudget(h.db, "2026-11", 30_000, ceiling), false, "second 300 rupees would pass 500");
  });
});
