import { test } from "node:test";
import assert from "node:assert/strict";
import { addJob, startHarness, PROFILE } from "./harness.js";

const ENV = { ALLOW_MOCK_PAYMENTS: "true", ADMIN_EMAILS: "boss@hirely.test" };
const RESUME = "Asha Rao\nChennai, Tamil Nadu, India\n\nEXPERIENCE\nSenior Data Analyst | Acme | Jan 2019 - Mar 2022\n- Built SQL reporting.\n\nEDUCATION\nB.Tech, Anna University, 2014 - 2018\n\nSKILLS\nSQL, Excel, Power BI\n";

test("public config: two plans, the pack, WhatsApp as coming soon, and the refund wording", async () => {
  const h = await startHarness(ENV);
  try {
    const c = (await h.browser().send("GET", "/api/public/config")).body;
    assert.deepEqual(c.plans.map((p: { id: string }) => p.id), ["basic", "plus"]);
    assert.equal(c.plans[0].pricePaise, 9900);
    assert.equal(c.plans[0].maxRoles, 1);
    assert.equal(c.plans[1].pricePaise, 19900);
    assert.equal(c.plans[1].maxRoles, 3);
    assert.equal(c.creditPack.pricePaise, 49900);
    assert.equal(c.creditPack.credits, 500);
    assert.equal(c.creditPack.validDays, 90);
    assert.equal(c.whatsapp, "coming soon");
    assert.ok(c.creditCosts.resumeCheck === 3 && c.creditCosts.tailor === 4 && c.creditCosts.bestJobs === 4);
    assert.ok(c.refund.text.includes("Rs 99") && c.refund.text.includes("7 days") && c.refund.text.includes("6/10"));
    assert.ok(c.refund.text.includes("never refunded"), "credits are never refunded");
    const text = JSON.stringify([c.plans, c.creditPack, c.refund, c.creditCosts]);
    const leftover = /starter|whatsapp_|\bpro\b|adzuna/i.exec(text);
    assert.equal(leftover, null, `old plan names or removed services: ${leftover?.[0]}`);
    assert.equal(c.supportEmail, "support@hirely.test", "support address from SUPPORT_EMAIL");
  } finally { await h.close(); }
});

test("intake: answer each question, see the next one, and finish with a complete profile", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("intake@example.com", "Ravi");
    let next = (await p.send("GET", "/api/intake/next")).body;
    assert.equal(next.next.key, "looking_for", "looking for is asked first");
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "looking_for", value: "jobs" })).status, 200);
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "roles", value: ["Data Analyst", "a", "b", "c"] })).status, 400, "at most three roles");
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "roles", value: ["Data Analyst"] })).status, 200);
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "nonsense", value: 1 })).body.error, "unknown_question");
    assert.equal((await p.send("POST", "/api/intake/answer", { key: "total_years", value: 0 })).status, 200);
    const answers: [string, unknown][] = [
      ["skills", ["SQL", "Excel"]], ["home_country", "IN"], ["work_countries", ["IN"]], ["remote_pref", "any"],
      ["locations", ["Chennai"]], ["expected_salary", 1200000], ["timezone", "Asia/Kolkata"],
    ];
    for (const [key, value] of answers) {
      const r = await p.send("POST", "/api/intake/answer", { key, value });
      assert.equal(r.status, 200, `${key}: ${JSON.stringify(r.body)}`);
    }
    next = (await p.send("GET", "/api/intake/next")).body;
    assert.equal(next.complete, true);
    assert.equal(next.next, null);
    // Founder change: the questions alone do not finish onboarding. The mobile number is needed too.
    assert.equal((await p.send("GET", "/api/account")).body.profile.onboardedAt, null, "not onboarded before a mobile number");
    assert.equal((await p.send("PUT", "/api/account/mobile", { mobileNumber: "+919876543210" })).body.error, "mobile_consent_required");
    assert.equal((await p.send("PUT", "/api/account/mobile", { mobileNumber: "+919876543210", mobileConsent: true })).status, 200);
    const acc = (await p.send("GET", "/api/account")).body;
    assert.ok(acc.profile.onboardedAt, "profile is onboarded");
    assert.deepEqual(acc.profile.roles, ["Data Analyst"]);
    assert.equal(acc.profile.homeCountry, "IN");
    const summary = (await p.send("GET", "/api/intake/summary")).body;
    assert.equal(summary.complete, true);
    assert.ok(summary.items.some((i: { key: string }) => i.key === "roles"));
  } finally { await h.close(); }
});

test("intake: a resume is read without AI, and the questions say what we found", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("resume@example.com", "Asha Rao");
    const up = await p.upload("/api/profile/resume", "resume.txt", RESUME);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.ok(up.body.parse.totalYears, "years from the dated experience");
    assert.equal(up.body.guess.countries[0], "IN");
    assert.ok(up.body.guess.roles.includes("Senior Data Analyst"));
    const q = (await p.send("GET", "/api/intake")).body;
    const roles = q.questions.find((x: { key: string }) => x.key === "roles");
    assert.ok(roles.prefilledText.startsWith("We found "), roles.prefilledText);
    // Education dates never become years of experience.
    assert.ok(up.body.parse.totalYears.value < 8.5, `years ${up.body.parse.totalYears.value}`);
    // The intake also asks for years in the field when the resume cannot tell.
    assert.ok(q.questions.some((x: { key: string }) => x.key === "total_years"));
  } finally { await h.close(); }
});

test("internships: asked early; a student choosing internships gets internship roles and no seniority prompt", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("student@example.com", "Meera");
    const first = (await p.send("GET", "/api/intake/next")).body.next;
    assert.equal(first.key, "looking_for");
    await p.send("POST", "/api/intake/answer", { key: "looking_for", value: "internships" });
    const q = (await p.send("GET", "/api/intake")).body.questions;
    const roles = q.find((x: { key: string }) => x.key === "roles");
    assert.ok(roles.options.some((o: { value: string }) => o.value === "Data Analyst Intern"), "internship role suggestions");
    await p.send("POST", "/api/intake/answer", { key: "roles", value: ["Senior Software Engineer"] });
    await p.send("POST", "/api/intake/answer", { key: "total_years", value: 0 });
    await p.send("POST", "/api/intake/answer", { key: "skills", value: ["Python"] });
    const all = (await p.send("GET", "/api/intake")).body.questions;
    assert.ok(!all.some((x: { key: string }) => x.key === "contradiction:seniority"), "no seniority prompt for an internship seeker");
  } finally { await h.close(); }
});

test("niche: an uncovered niche is recorded once, support is emailed, and the 24-hour promise is made", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("niche@example.com", "Dev");
    await p.send("PUT", "/api/profile", { ...PROFILE, roles: ["Quantum Lawyer"] });
    const preview = (await p.send("GET", "/api/matches/preview")).body;
    assert.equal(preview.covered, false);
    const r = await p.send("POST", "/api/niche-requests", { niche: "Quantum Lawyer", countries: ["IN"] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.covered, false);
    assert.equal(r.body.willAddWithin24h, true);
    assert.ok(r.body.message.includes("within 24 hours"));
    assert.equal(h.mails.filter((m) => m.to === "support@hirely.test" && m.subject.includes("quantum lawyer")).length, 1, "support emailed");
    const again = await p.send("POST", "/api/niche-requests", { niche: "quantum lawyer", countries: ["IN"] });
    assert.equal(again.body.duplicate, true, "no duplicate row");
    assert.equal(h.mails.filter((m) => m.subject.toLowerCase().includes("quantum lawyer")).length, 1, "no second email");
    assert.equal((await h.db.query("select 1 from niche_requests")).length, 1);
  } finally { await h.close(); }
});

test("niche: a covered niche gets no 24-hour promise; admin marks it added and the person is emailed", async () => {
  const h = await startHarness(ENV);
  try {
    await addJob(h.db, { title: "Data Analyst", company: "Covered Co" });
    const p = await h.user("covered@example.com", "Priya");
    await p.send("PUT", "/api/profile", { ...PROFILE });
    const r = await p.send("POST", "/api/niche-requests", { niche: "Data Analyst", countries: ["IN"] });
    assert.equal(r.body.covered, true);
    assert.equal(r.body.willAddWithin24h, false);
    assert.ok(!r.body.message.includes("24 hours"));

    const rare = await h.user("rare@example.com", "Rahul");
    await rare.send("PUT", "/api/profile", { ...PROFILE, roles: ["Beekeeper"] });
    const created = await rare.send("POST", "/api/niche-requests", { niche: "Beekeeper", countries: ["IN"] });
    const id = created.body.id;

    const boss = await h.user("boss@hirely.test", "Boss");
    const list = await boss.send("GET", "/api/admin/niche-requests");
    assert.equal(list.status, 200);
    assert.ok(list.body.requests.some((x: { niche: string }) => x.niche === "beekeeper"));
    const mark = await boss.send("POST", `/api/admin/niche-requests/${id}/added`, {});
    assert.equal(mark.status, 200);
    assert.equal(h.mails.filter((m) => m.to === "rare@example.com" && m.subject.includes("now open")).length, 1, "person emailed");
    assert.equal((await rare.send("GET", "/api/admin/niche-requests")).status, 403, "admin only");
  } finally { await h.close(); }
});

test("profile: remote preference, promotions consent (off by default), three niches on Plus", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("profile@example.com", "Sam");
    const saved = await p.send("PUT", "/api/profile", { ...PROFILE, roles: ["Data Analyst", "Business Analyst", "Data Engineer"], remotePref: "onsite" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.profile.remoteOk, false);
    assert.equal(saved.body.profile.roles.length, 3);
    assert.equal(saved.body.profile.promosOptIn, false, "promotions off by default");
    const opt = await p.send("PATCH", "/api/account/alerts", { promosOptIn: true });
    assert.equal(opt.body.profile.promosOptIn, true);
    assert.equal((await p.send("PUT", "/api/profile", { ...PROFILE, homeCountry: "ZZ" })).body.error, "invalid_country");
    assert.equal((await p.send("PUT", "/api/profile", { ...PROFILE, timezone: "Mars/Base" })).body.error, "invalid_timezone");
  } finally { await h.close(); }
});

test("account: export includes the credit ledger; purchases grant the Basic trial", async () => {
  const h = await startHarness(ENV);
  try {
    const p = await h.user("export@example.com", "Ila");
    const plan = await p.send("POST", "/api/billing/checkout", { plan: "basic" });
    assert.equal((await p.send("POST", "/api/billing/confirm", { ref: plan.body.ref })).status, 200);
    const credits = (await p.send("GET", "/api/credits")).body;
    assert.equal(credits.remaining, 20, "20 trial credits");
    assert.equal(credits.grants[0].source, "trial");
    const exp = (await p.send("GET", "/api/account/export")).body;
    assert.ok(Array.isArray(exp.aiCredits) && exp.aiCredits.length === 1);
    assert.ok(!("phone" in (exp.profile ?? {})));
  } finally { await h.close(); }
});
