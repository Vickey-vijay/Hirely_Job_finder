import { test } from "node:test";
import assert from "node:assert/strict";
import { startHarness } from "./harness.js";

const ENV = {};

test("saved jobs: star keeps a job in Saved without changing its status, and only for its owner", async () => {
  const h = await startHarness(ENV);
  try {
    const mine = await h.user("star@example.com", "Star");
    const other = await h.user("other@example.com", "Other");
    const uid = (await mine.send("GET", "/api/account")).body.user.id;
    const [src] = await h.db.query<{ id: string }>("insert into sources (kind, token, company) values ('greenhouse','t-star','Acme') returning id");
    const [job] = await h.db.query<{ id: string }>("insert into jobs (source_id, external_id, company, title, location, url, description) values ($1,'1','Acme','Developer','Pune','https://example.com/1','x') returning id", [src.id]);
    const [m] = await h.db.query<{ id: string }>("insert into matches (user_id, job_id, score) values ($1,$2,8) returning id", [uid, job.id]);

    assert.equal((await mine.send("GET", "/api/matches?status=saved")).body.matches.length, 0);
    assert.equal((await other.send("PATCH", `/api/matches/${m.id}`, { saved: true })).status, 404, "someone else cannot save it");
    assert.equal((await mine.send("PATCH", `/api/matches/${m.id}`, { saved: true })).status, 200);
    const saved = (await mine.send("GET", "/api/matches?status=saved")).body.matches;
    assert.equal(saved.length, 1);
    assert.equal(saved[0].status, "new", "saving does not move the job");
    assert.equal((await other.send("GET", "/api/matches?status=saved")).body.matches.length, 0);
    await mine.send("PATCH", `/api/matches/${m.id}`, { feedback: "good" });
    assert.equal((await mine.send("GET", "/api/matches?status=saved")).body.matches.length, 1, "other updates keep it saved");
    await mine.send("PATCH", `/api/matches/${m.id}`, { saved: false });
    assert.equal((await mine.send("GET", "/api/matches?status=saved")).body.matches.length, 0);
  } finally { await h.close(); }
});

test("profile page: saves salary and cities, keeps saved jobs, and the set-up summary shows the new values", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("prof@example.com", "Prof");
    const uid = (await p.send("GET", "/api/account")).body.user.id;
    const [src] = await h.db.query<{ id: string }>("insert into sources (kind, token, company) values ('greenhouse','t-prof','Acme') returning id");
    const ids: string[] = [];
    for (const n of [1, 2]) {
      const [job] = await h.db.query<{ id: string }>("insert into jobs (source_id, external_id, company, title, location, url, description) values ($1,$2,'Acme','Developer','Pune','https://example.com','x') returning id", [src.id, String(n)]);
      const [m] = await h.db.query<{ id: string }>("insert into matches (user_id, job_id, score, saved) values ($1,$2,8,$3) returning id", [uid, job.id, n === 1]);
      ids.push(m.id);
    }
    const body = { name: "Prof Two", roles: ["Software Engineer"], skills: ["Python"], locations: ["Pune", "My Town"], experienceYears: 4, homeCountry: "IN", workCountries: ["IN"],
      needsSponsorship: false, remotePref: "any", lookingFor: "jobs", expectedSalary: 2000000, timezone: "Asia/Kolkata", maxAlertsPerDay: 7, mobileNumber: "+919876543210", mobileConsent: true };
    const r = await p.send("PUT", "/api/profile", body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.profile.expectedSalary, 2000000);
    assert.equal(r.body.profile.salaryCurrency, "INR");
    assert.deepEqual(r.body.profile.locations, ["Pune", "My Town"]);
    assert.equal(r.body.profile.maxAlertsPerDay, 7);
    const kept = await h.db.query<{ id: string }>("select id from matches where id = $1", [ids[0]]);
    assert.equal(kept.length, 1, "a saved job survives a profile change");
    const items = (await p.send("GET", "/api/intake/summary")).body.items as { key: string; value: unknown }[];
    const val = (k: string) => items.find((i) => i.key === k)?.value;
    assert.deepEqual(val("roles"), ["Software Engineer"]);
    assert.equal(val("total_years"), 4);
    assert.equal(val("expected_salary"), 2000000);
    assert.equal((await p.send("PUT", "/api/profile", { ...body, expectedSalary: -5 })).status, 400);
  } finally { await h.close(); }
});

test("dashboard: counts and top matches come only from the signed-in person's matches", async () => {
  const h = await startHarness(ENV);
  try {
    const mine = await h.user("dash@example.com", "Dash");
    const other = await h.user("dash2@example.com", "Other");
    const uid = (await mine.send("GET", "/api/account")).body.user.id;
    const [src] = await h.db.query<{ id: string }>("insert into sources (kind, token, company) values ('greenhouse','t-dash','Acme') returning id");
    for (const [n, score, status, saved] of [[1, 9, "new", true], [2, 6, "new", false], [3, 8, "applied", false]] as const) {
      const [job] = await h.db.query<{ id: string }>("insert into jobs (source_id, external_id, company, title, location, url, description) values ($1,$2,$3,'Developer','Pune','https://example.com','x') returning id", [src.id, String(n), `Co ${n}`]);
      await h.db.query("insert into matches (user_id, job_id, score, status, saved) values ($1,$2,$3,$4,$5)", [uid, job.id, score, status, saved]);
    }
    const d = (await mine.send("GET", "/api/dashboard")).body;
    assert.deepEqual(d.counts, { new: 2, today: 2, strong: 1, saved: 1, applied: 1 });
    assert.equal(d.week.length, 7);
    assert.equal(d.week.reduce((s: number, x: { count: number }) => s + x.count, 0), 3);
    assert.deepEqual(d.top.map((t: { company: string }) => t.company), ["Co 1", "Co 2"]);
    const o = (await other.send("GET", "/api/dashboard")).body;
    assert.equal(o.counts.new, 0);
    assert.equal(o.top.length, 0);
  } finally { await h.close(); }
});

test("admin: only ADMIN_EMAILS; a database flag grants nothing", async () => {
  const h = await startHarness({ ADMIN_EMAILS: "owner@example.com" });
  try {
    const owner = await h.user("owner@example.com", "Owner");
    const person = await h.user("person@example.com", "Person");
    await h.db.query("update users set is_admin = true where email = 'person@example.com'");
    assert.equal((await owner.send("GET", "/api/admin/overview")).status, 200);
    for (const path of ["/api/admin/overview", "/api/admin/users", "/api/admin/sources", "/api/admin/niche-requests", "/api/admin/ai"]) {
      assert.equal((await person.send("GET", path)).status, 403, path);
    }
    assert.equal((await person.send("GET", "/api/account")).body.user.isAdmin, false);
  } finally { await h.close(); }
});

test("alerts: the default is 10 a day and set-up never asks; salary preference is saved with its currency", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("alerts10@example.com", "Ten");
    assert.equal((await p.send("GET", "/api/account")).body.profile.maxAlertsPerDay, null, "no limit by default");
    const keys = (await p.send("GET", "/api/intake")).body.questions.map((q: { key: string }) => q.key);
    assert.ok(!keys.includes("max_alerts_per_day"));
    assert.ok(keys.includes("expected_salary"));
    await p.send("POST", "/api/intake/answer", { key: "home_country", value: "IN" });
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "expected_salary", value: 1800000 })).status, 200);
    const [row] = await h.db.query<{ expected_salary: string; salary_currency: string }>("select expected_salary, salary_currency from profiles p join users u on u.id = p.user_id where u.email = 'alerts10@example.com'");
    assert.equal(Number(row.expected_salary), 1800000);
    assert.equal(row.salary_currency, "INR");
  } finally { await h.close(); }
});
