/**
 * The intake question engine. No AI: the questions are fixed, each is pre-filled from the resume parse (or the
 * profile) with a "We found X. Right?" line, and each answer is saved as it is given.
 * Contradiction checks run once the core questions are answered, and at most two of them are ever asked.
 */
import { COUNTRIES, countryName, countryTz, COUNTRY_CODES } from "../geo.js";
import type { LookingFor } from "../match.js";
import { ALL_ROLES, ALL_SKILLS, CITIES, DOMAINS, INTERNSHIP_ROLES } from "../taxonomy.js";
import { isValidTimeZone } from "../time.js";
import { isSeniorTitle, type ResumeParse } from "./parse.js";

export type Kind = "single" | "multi" | "number" | "bool";
export type Option = { value: string; label: string; /** A heading the screen groups this choice under, so long lists are not one endless scroll. */ group?: string };
export type Question = {
  key: string;
  kind: Kind;
  prompt: string;
  options?: Option[];
  max?: number;
  /** Pre-filled value: the saved answer, else what the resume or profile says. */
  value: unknown;
  /** "We found X. Right?" when the resume gave us something; null otherwise. */
  foundText: string | null;
  confidence: "high" | "medium" | null;
  answered: boolean;
  /** Contradiction prompts are asked after the core questions, and at most two of them. */
  contradiction: boolean;
};

const TZ_OPTIONS: Option[] = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney"]
  .map((z) => ({ value: z, label: z.replace(/_/g, " ") }));
const REMOTE_OPTIONS: Option[] = [
  { value: "remote", label: "Remote only" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "On-site" }, { value: "any", label: "Any" },
];
const LOOKING_OPTIONS: Option[] = [
  { value: "jobs", label: "Jobs" }, { value: "internships", label: "Internships" }, { value: "both", label: "Both" },
];

const SALARY_MAX = 1_000_000_000;
const CURRENCY: Record<string, string> = { IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", AE: "AED", SA: "SAR", JP: "JPY", CH: "CHF",
  DE: "EUR", FR: "EUR", NL: "EUR", IE: "EUR", ES: "EUR", PT: "EUR", IT: "EUR" };
export const salaryCurrency = (country: string | null | undefined) => (country && CURRENCY[country]) || "USD";

/** What is saved for this person, plus their profile (fallback for pre-fills). */
export type IntakeCtx = {
  answers: Record<string, unknown>;
  parse: ResumeParse | null;
  profile: {
    roles: string[]; skills: string[]; locations: string[]; experience_years: number; field_years: number | null;
    home_country: string; work_countries: string[]; needs_sponsorship: boolean; timezone: string; remote_pref: string;
    looking_for: LookingFor; expected_salary: number | null;
  };
};

export const CORE_KEYS = ["looking_for", "roles", "total_years", "skills", "home_country", "work_countries", "remote_pref", "locations", "expected_salary", "timezone"];

const lookingFor = (c: IntakeCtx): LookingFor => (c.answers.looking_for ?? prefill(c, "looking_for")) as LookingFor;
const wantsInternships = (c: IntakeCtx) => { const l = lookingFor(c); return l === "internships" || l === "both"; };

/** Value to show: the answer if given, else the resume's reading, else the profile. */
function prefill(c: IntakeCtx, key: string): unknown {
  if (key in c.answers) return c.answers[key];
  const p = c.parse;
  switch (key) {
    case "looking_for": return p?.titles.some((t) => /\bintern/i.test(t.value)) ? "internships" : c.profile.looking_for;
    case "roles": return p?.titles.length ? p.titles.slice(0, 3).map((t) => t.value) : c.profile.roles;
    case "total_years": return p?.totalYears?.value ?? (c.profile.experience_years || null);
    case "field_years": return p?.fieldYears?.value ?? c.profile.field_years ?? null;
    case "skills": return p?.skills.length ? p.skills.map((s) => s.value) : c.profile.skills;
    case "home_country": return p?.countries[0]?.value ?? (c.profile.home_country || null);
    case "work_countries": {
      const home = (prefill(c, "home_country") as string | null) ?? null;
      return c.profile.work_countries.length ? c.profile.work_countries : home ? [home] : [];
    }
    case "needs_sponsorship": return c.profile.needs_sponsorship;
    case "remote_pref": return c.profile.remote_pref || "any";
    case "locations": return p?.locations.length ? p.locations.map((l) => l.value) : c.profile.locations;
    case "timezone": {
      const home = (prefill(c, "home_country") as string | null) ?? null;
      return (home && countryTz(home)) || c.profile.timezone || "Asia/Kolkata";
    }
    case "expected_salary": return c.profile.expected_salary;
    default: return null;
  }
}

/** The "We found X" line, from the resume reading. Null when the resume gave nothing. */
function found(c: IntakeCtx, key: string): { text: string | null; confidence: "high" | "medium" | null } {
  const p = c.parse;
  if (!p) return { text: null, confidence: null };
  const list = (xs: { value: string; confidence: "high" | "medium" }[], n: number) => xs.slice(0, n).map((x) => x.value).join(", ");
  switch (key) {
    case "looking_for": return p.titles.some((t) => /\bintern/i.test(t.value)) ? { text: "internship roles", confidence: "high" } : { text: null, confidence: null };
    case "roles": return p.titles.length ? { text: list(p.titles, 3), confidence: p.titles[0].confidence } : { text: null, confidence: null };
    case "total_years": return p.totalYears ? { text: `${p.totalYears.value} years of experience`, confidence: p.totalYears.confidence } : { text: null, confidence: null };
    case "skills": return p.skills.length ? { text: `${list(p.skills, 4)}${p.skills.length > 4 ? ` and ${p.skills.length - 4} more` : ""}`, confidence: "medium" } : { text: null, confidence: null };
    case "home_country": return p.countries[0] ? { text: countryName(p.countries[0].value), confidence: "high" } : { text: null, confidence: null };
    case "locations": return p.locations.length ? { text: list(p.locations, 3), confidence: "high" } : { text: null, confidence: null };
    default: return { text: null, confidence: null };
  }
}


/** Headings for the long lists. Roles and skills follow the field they belong to; cities and countries follow the region. */
const FIELD_OF_ROLE = new Map<string, string>();
const FIELD_OF_SKILL = new Map<string, string>();
for (const d of DOMAINS) { for (const r of d.roles) if (!FIELD_OF_ROLE.has(r)) FIELD_OF_ROLE.set(r, d.name); for (const k of d.skills) if (!FIELD_OF_SKILL.has(k)) FIELD_OF_SKILL.set(k, d.name); }
const REGION_OF_CITY: Record<string, string[]> = {
  "India, South": ["Bengaluru", "Hyderabad", "Chennai", "Kochi", "Coimbatore", "Thiruvananthapuram", "Visakhapatnam", "Mysuru", "Madurai", "Mangaluru", "Hubballi", "Belagavi", "Vijayawada", "Guntur", "Tirupati", "Warangal", "Salem", "Tiruchirappalli", "Tirunelveli", "Erode", "Vellore", "Puducherry", "Kozhikode", "Thrissur"],
  "India, West": ["Pune", "Mumbai", "Ahmedabad", "Navi Mumbai", "Thane", "Vadodara", "Surat", "Rajkot", "Nashik", "Aurangabad", "Nagpur", "Goa"],
  "India, North": ["Delhi", "Gurugram", "Noida", "Ghaziabad", "Faridabad", "Greater Noida", "Chandigarh", "Mohali", "Jaipur", "Lucknow", "Dehradun", "Amritsar", "Ludhiana", "Kanpur", "Varanasi", "Agra", "Jodhpur", "Udaipur"],
  "India, East and Central": ["Kolkata", "Bhubaneswar", "Patna", "Ranchi", "Raipur", "Guwahati", "Indore", "Bhopal", "Gwalior", "Jabalpur", "Jamshedpur", "Siliguri"],
  "Middle East": ["Dubai", "Abu Dhabi", "Doha", "Riyadh"],
  "Asia Pacific": ["Singapore", "Kuala Lumpur", "Tokyo", "Hong Kong", "Sydney", "Melbourne", "Auckland"],
  "Europe": ["London", "Manchester", "Dublin", "Berlin", "Munich", "Amsterdam", "Paris", "Zurich", "Stockholm", "Warsaw", "Madrid", "Barcelona", "Lisbon"],
  "North America": ["Toronto", "Vancouver", "Montreal", "New York", "San Francisco", "Seattle", "Austin", "Boston", "Chicago", "Los Angeles"],
};
const REGION_BY_CITY = new Map<string, string>(Object.entries(REGION_OF_CITY).flatMap(([g, cs]) => cs.map((c) => [c, g] as [string, string])));
const POPULAR_COUNTRIES = ["IN", "US", "GB", "CA", "AU", "SG", "AE", "DE"];

/** The found-text fields of a question, from the resume reading. */
const fx = (c: IntakeCtx, key: string) => { const f = found(c, key); return { foundText: f.text, confidence: f.confidence }; };

const numeric = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Core questions, in order. A question whose condition is false is left out. */
function coreQuestions(c: IntakeCtx): Omit<Question, "answered" | "contradiction">[] {
  const interns = wantsInternships(c);
  const homeRaw = c.answers.home_country ?? prefill(c, "home_country");
  const home = typeof homeRaw === "string" ? homeRaw : null;
  const work = (c.answers.work_countries ?? prefill(c, "work_countries")) as string[];
  const totalRaw = numeric(c.answers.total_years ?? prefill(c, "total_years")) ?? 0;
  const suggested = (c.parse?.titles ?? []).map((t) => t.value); // the person's own roles first, then the standard list
  const suggestedSet = new Set(suggested);
  const roleOptions: Option[] = [...new Set([...suggested, ...ALL_ROLES, ...(interns ? INTERNSHIP_ROLES : [])])]
    .map((r) => ({ value: r, label: r, group: suggestedSet.has(r) ? "From your resume" : FIELD_OF_ROLE.get(r) ?? "Internships" }));
  const foundSkills = new Set((c.parse?.skills ?? []).map((x) => x.value));
  const skillOptions: Option[] = [...new Set([...foundSkills, ...ALL_SKILLS])].map((k) => ({ value: k, label: k, group: foundSkills.has(k) ? "From your resume" : FIELD_OF_SKILL.get(k) ?? "Other" }));
  const countryOptions: Option[] = COUNTRIES.map((x) => ({ value: x.code, label: x.name, group: POPULAR_COUNTRIES.includes(x.code) ? "Popular" : "All countries, A to Z" }));
  const cityOptions: Option[] = CITIES.map((x) => ({ value: x, label: x, group: REGION_BY_CITY.get(x) ?? "Other" }));
  const qs: Omit<Question, "answered" | "contradiction">[] = [
    { key: "looking_for", kind: "single", prompt: "Are you looking for jobs, internships, or both?", options: LOOKING_OPTIONS, value: prefill(c, "looking_for"), ...fx(c, "looking_for") },
    { key: "roles", kind: "multi", max: 3, prompt: "Which job roles do you want? Up to three.", options: roleOptions, value: prefill(c, "roles"), ...fx(c, "roles") },
    { key: "total_years", kind: "number", prompt: "How many years of work experience do you have in total? Enter 0 if you are a fresher or a student.", value: prefill(c, "total_years"), ...fx(c, "total_years") },
  ];
  const fieldUnclear = c.parse ? c.parse.fieldYears === null : true; // no resume means we cannot tell, so ask
  if (fieldUnclear && totalRaw > 0 && !interns) {
    qs.push({ key: "field_years", kind: "number", prompt: "How many of those years were in the field of your target role?", value: prefill(c, "field_years"), foundText: null, confidence: null });
  }
  qs.push(
    { key: "skills", kind: "multi", max: 40, prompt: "Which skills do you use? Pick from the list or type your own.", options: skillOptions, value: prefill(c, "skills"), ...fx(c, "skills") },
    { key: "home_country", kind: "single", prompt: "Which country do you live in now?", options: countryOptions, value: prefill(c, "home_country"), ...fx(c, "home_country") },
    { key: "work_countries", kind: "multi", max: 10, prompt: "Which countries can you work in?", options: countryOptions, value: prefill(c, "work_countries"), foundText: null, confidence: null },
  );
  if (home && work.some((w) => w !== home)) {
    qs.push({ key: "needs_sponsorship", kind: "bool", prompt: "Will you need a work visa or sponsorship to work in one of those other countries?", value: prefill(c, "needs_sponsorship"), foundText: null, confidence: null });
  }
  qs.push(
    { key: "remote_pref", kind: "single", prompt: "Do you want remote, hybrid, on-site, or any?", options: REMOTE_OPTIONS, value: prefill(c, "remote_pref"), foundText: null, confidence: null },
    { key: "locations", kind: "multi", max: 15, prompt: "Which cities do you prefer? Optional. Pick from the list or type your own.", options: cityOptions, value: prefill(c, "locations"), ...fx(c, "locations") },
    { key: "expected_salary", kind: "number", max: SALARY_MAX, prompt: interns
        ? (salaryCurrency(home) === "INR" ? "What stipend are you hoping for, as a yearly amount in lakhs (LPA)? For example 1.2 for 1,20,000 a year. Enter 0 for no preference." : `What monthly or yearly stipend are you hoping for, as a yearly amount in ${salaryCurrency(home)}? Enter 0 for no preference.`)
        : (salaryCurrency(home) === "INR" ? "What yearly salary package are you hoping for, in lakhs (LPA)? For example 12 or 8.5. Enter 0 for no preference." : `What yearly salary package are you hoping for, in ${salaryCurrency(home)}? Enter 0 for no preference.`), value: prefill(c, "expected_salary"), foundText: null, confidence: null },
    { key: "timezone", kind: "single", prompt: "Which time zone should your 9 AM morning summary use?", options: TZ_OPTIONS, value: prefill(c, "timezone"), foundText: null, confidence: null },
  );
  return qs;
}

/** Contradictions, in the order they are checked. Only the first two that apply are ever asked. */
function contradictions(c: IntakeCtx): Omit<Question, "answered" | "contradiction">[] {
  const out: Omit<Question, "answered" | "contradiction">[] = [];
  const total = numeric(c.answers.total_years) ?? numeric(prefill(c, "total_years"));
  const field = numeric(c.answers.field_years) ?? numeric(prefill(c, "field_years"));
  const roles = (c.answers.roles ?? prefill(c, "roles")) as string[];
  const skills = ((c.answers.skills ?? prefill(c, "skills")) as string[]).map((s) => s.toLowerCase());
  if (total !== null && field !== null && field > total + 0.5) {
    out.push({ key: "contradiction:field_years", kind: "number", prompt: `Your years in this field (${field}) are more than your total years (${total}). How many years have you worked in this field?`, value: field, foundText: null, confidence: null, max: total });
  }
  const r = roles?.[0];
  const domain = r ? DOMAINS.find((d) => d.roles.includes(r)) : undefined;
  if (r && domain && skills.length && !domain.skills.some((s) => skills.includes(s.toLowerCase()))) {
    out.push({ key: "contradiction:role_skills", kind: "bool", prompt: `You asked for ${r}, but your skills do not include its usual skills (${domain.skills.slice(0, 4).join(", ")}). Keep this role?`, value: true, foundText: null, confidence: null });
  }
  // Students and freshers choosing internships never get a seniority prompt.
  if (!wantsInternships(c) && total !== null && total < 2 && (roles ?? []).some(isSeniorTitle)) {
    out.push({ key: "contradiction:seniority", kind: "bool", prompt: "Your roles include a senior title, but you have under 2 years of experience. Keep this role?", value: true, foundText: null, confidence: null });
  }
  return out;
}

const isDone = (c: IntakeCtx, key: string) => key in c.answers;

/** Every question that applies right now, in order, with its state. */
export function listQuestions(c: IntakeCtx): Question[] {
  const core = coreQuestions(c).map((q) => ({ ...q, answered: isDone(c, q.key), contradiction: false }));
  const coreDone = CORE_KEYS.every((k) => isDone(c, k));
  const cons = coreDone ? contradictions(c).slice(0, 2).map((q) => ({ ...q, answered: isDone(c, q.key), contradiction: true })) : [];
  return [...core, ...cons];
}

export function nextQuestion(c: IntakeCtx): Question | null {
  return listQuestions(c).find((q) => !q.answered) ?? null;
}

/** Checks one answer against its question. Returns the cleaned value, or an error code. */
export function validate(c: IntakeCtx, key: string, raw: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const q = listQuestions(c).find((x) => x.key === key) ?? allKnown(c).find((x) => x.key === key);
  if (!q) return { ok: false, error: "unknown_question" };
  const bad = { ok: false as const, error: "invalid_answer" };
  switch (q.kind) {
    case "bool": return typeof raw === "boolean" ? { ok: true, value: raw } : bad;
    case "number": {
      if (typeof raw !== "number" || !Number.isFinite(raw)) return bad;
      const max = q.max ?? 50;
      if (raw < 0 || raw > max) return bad;
      return { ok: true, value: Math.round(raw * 10) / 10 };
    }
    case "single": {
      if (typeof raw !== "string") return bad;
      if (key === "timezone") return isValidTimeZone(raw) ? { ok: true, value: raw } : bad;
      return q.options?.some((o) => o.value === raw) ? { ok: true, value: raw } : bad;
    }
    case "multi": {
      if (!Array.isArray(raw) || !raw.every((x) => typeof x === "string")) return bad;
      const clean = [...new Set(raw.map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 0 && s.length <= 60))];
      if (clean.length > (q.max ?? 10)) return bad;
      if (key === "work_countries" && !clean.every((x) => COUNTRY_CODES.includes(x))) return bad;
      if (key === "roles" && clean.length < 1) return bad;
      return { ok: true, value: clean };
    }
  }
}

/** Every question key this person could be asked, including contradictions (so an earlier answer can be edited). */
function allKnown(c: IntakeCtx): Question[] {
  const all: Question[] = [...coreQuestions(c), ...contradictions(c)].map((q) => ({ ...q, answered: isDone(c, q.key), contradiction: q.key.startsWith("contradiction:") }));
  return all;
}

/** The profile columns an answer writes to. Returned as a patch, applied by the route. */
export function profilePatch(c: IntakeCtx, key: string, value: unknown): Record<string, unknown> {
  switch (key) {
    case "looking_for": return { looking_for: value };
    case "roles": return { roles: value, headline: (value as string[])[0] ?? "" };
    case "total_years": return { experience_years: value };
    case "field_years": return { field_years: value };
    case "contradiction:field_years": return { field_years: value };
    case "skills": return { skills: value };
    case "home_country": return { home_country: value };
    case "work_countries": {
      const home = (c.answers.home_country as string | undefined) ?? undefined;
      const list = [...new Set([...(value as string[]), ...(home ? [home] : [])])];
      return { work_countries: list };
    }
    case "needs_sponsorship": return { needs_sponsorship: value };
    case "remote_pref": return { remote_pref: value, remote_ok: value !== "onsite" };
    case "locations": return { locations: value };
    case "timezone": return { timezone: value };
    case "expected_salary": return { expected_salary: value, salary_currency: salaryCurrency((c.answers.home_country as string | undefined) ?? c.profile.home_country) };
    default: return {};
  }
}

/** Domain name for a role, so the profile keeps its domain without a question. */
export function domainFor(roles: string[]): string {
  const d = DOMAINS.find((x) => roles.some((r) => x.roles.includes(r)));
  return d?.name ?? "";
}

export const labelFor = (key: string): string => ({
  looking_for: "Jobs or internships", roles: "Target roles", total_years: "Total experience (years)", field_years: "Years in your field",
  skills: "Skills", home_country: "Country you live in", work_countries: "Countries you can work in", needs_sponsorship: "Need sponsorship",
  remote_pref: "Remote preference", locations: "Preferred cities", timezone: "Time zone", expected_salary: "Expected yearly salary",
  "contradiction:field_years": "Years in your field", "contradiction:role_skills": "Role check", "contradiction:seniority": "Seniority check",
} as Record<string, string>)[key] ?? key;

