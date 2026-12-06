/**
 * Deterministic resume reader. No AI: section headings, dated experience ranges, a skills list, job titles,
 * the header's location. Every fact says how sure we are: high (stated in a clear section), medium (found in
 * running text), or it is left out. Years come from merged date ranges in the experience section only;
 * education dates never count.
 */
import { ALL_ROLES, ALL_SKILLS, CITIES } from "../taxonomy.js";
import { resolveLocation } from "../geo.js";
import { roleFit } from "../match.js";

export type Confidence = "high" | "medium";
export type Fact<T> = { value: T; confidence: Confidence };

export type ResumeParse = {
  headline: Fact<string> | null;
  titles: Fact<string>[];
  skills: Fact<string>[];
  locations: Fact<string>[];
  countries: Fact<string>[];
  /** Total years of experience from merged date ranges (or a stated "N years of experience"). null = unclear. */
  totalYears: Fact<number> | null;
  /** Years in the field of the detected titles. null = unclear, so the intake asks. */
  fieldYears: Fact<number> | null;
  /** Dated experience ranges as year-month strings. end is null when the job is current. */
  ranges: { start: string; end: string | null; inExperienceSection: boolean }[];
  sections: string[];
};

const SECTION_RULES: [RegExp, string][] = [
  [/^(work |professional |relevant |internship |)?(experience|employment|work history|career history|career|work experience|professional experience)( history)?$/, "experience"],
  [/^(education|academic|academics|qualifications?|education and training|education and qualifications)$/, "education"],
  [/^(skills|technical skills|core skills|key skills|skill set|tools|technologies|tech stack|competencies|skills and tools)$/, "skills"],
  [/^(projects?|personal projects|academic projects|key projects)$/, "projects"],
  [/^(certifications?|certificates?|licenses?|courses|training)$/, "certifications"],
  [/^(summary|profile|professional summary|objective|career objective|about( me)?)$/, "summary"],
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NOW_WORD = "(present|current|now|till date|to date|today|ongoing)";
const RANGE_RE = new RegExp(`(?:${MON}\\.?,?\\s*)?((?:19|20)\\d{2})\\s*(?:-|–|—|to|till|until)\\s*(?:${MON}\\.?,?\\s*)?(?:((?:19|20)\\d{2})|${NOW_WORD})`, "i");
const SLASH_RE = new RegExp(`(\\d{1,2})\\/((?:19|20)\\d{2})\\s*(?:-|–|—|to)\\s*(?:(\\d{1,2})\\/)?((?:19|20)\\d{2}|${NOW_WORD})`, "i");
const EDU_RE = /\b(b\.?\s?tech|b\.?\s?e|b\.?\s?sc|m\.?\s?sc|bca|mca|m\.?\s?tech|bachelor|master|mba|degree|diploma|university|college|school|institute|secondary|higher secondary|ssc|hsc|10th|12th|cgpa|gpa|phd|graduation|class x|class xii)\b/i;
const TITLE_WORDS = /\b(engineer|developer|analyst|manager|executive|designer|consultant|specialist|intern|lead|associate|officer|coordinator|assistant|architect|administrator|accountant|teacher|nurse|technician|recruiter|writer|marketer|scientist|pharmacist|representative|supervisor|director|head)\b/i;
const SENIOR_TITLE = /\b(senior|sr|lead|principal|staff|manager|head|director|vp|chief)\b/i;
const STATED_YEARS = /(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years|yrs)(?:\s+of)?\s+(?:total\s+|overall\s+|relevant\s+|professional\s+|work\s+)?(?:experience|exp)/i;

const monthIndex = (m: string) => MONTHS.indexOf(m.slice(0, 3).toLowerCase());
const toMonths = (y: number, m: number) => y * 12 + m;

/** Whole-word search in normalised text. */
function has(hay: string, term: string): boolean {
  const t = term.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim();
  if (!t) return false;
  return new RegExp(`(?<![a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9+#])`).test(hay);
}

const normLine = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();

type Ranged = { start: number; end: number; line: string; experience: boolean; current: boolean };

/** Reads one date range from a line. Returns month numbers (year*12 + month) and the end in "now" terms when current. */
function readRange(line: string): { start: number; end: number; current: boolean } | null {
  const slash = SLASH_RE.exec(line);
  if (slash) {
    const sm = Number(slash[1]) - 1, sy = Number(slash[2]);
    const isNow = /[a-z]/i.test(slash[4]);
    const ey = isNow ? new Date().getFullYear() : Number(slash[4]);
    const em = slash[3] ? Number(slash[3]) - 1 : isNow ? new Date().getMonth() : 11;
    if (sm < 0 || sm > 11 || em < 0 || em > 11) return null;
    return { start: toMonths(sy, sm), end: toMonths(ey, em), current: isNow };
  }
  // Groups: 1 start month, 2 start year, 3 end month, 4 end year or a "now" word.
  const m = RANGE_RE.exec(line);
  if (!m) return null;
  const sy = Number(m[2]);
  const sm = m[1] ? monthIndex(m[1]) : 0;
  const current = !/^\d{4}$/.test(m[4] ?? "");
  const ey = current ? new Date().getFullYear() : Number(m[4]);
  const em = m[3] ? monthIndex(m[3]) : current ? new Date().getMonth() : 11;
  if (sy < 1970 || ey < sy || (current === false && ey === sy && em < sm)) return null;
  if (ey > new Date().getFullYear() + 1) return null;
  return { start: toMonths(sy, Math.max(0, sm)), end: toMonths(ey, Math.max(0, em)), current };
}

/** Total months covered by a set of [start, end] month spans, overlaps counted once. */
export function mergedMonths(spans: { start: number; end: number }[]): number {
  if (!spans.length) return 0;
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let total = 0;
  let cs = sorted[0].start, ce = sorted[0].end;
  for (let i = 1; i < sorted.length; i++) {
    const s = sorted[i];
    if (s.start > ce + 1) { total += ce - cs + 1; cs = s.start; ce = s.end; }
    else ce = Math.max(ce, s.end);
  }
  return total + (ce - cs + 1);
}

const yearsFromMonths = (months: number) => Math.round((months / 12) * 10) / 10;
const ym = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;

/** Title candidate from a line in the experience section: the part before the company or dates. */
function titleFromLine(line: string): string | null {
  const cut = line.split(/\s+at\s+|\s+[-–—|]\s+|\s\|\s|\(|,\s|\s\d{4}/i)[0].replace(/\s+/g, " ").trim();
  if (cut.length < 4 || cut.length > 60) return null;
  return cut;
}

export function parseResume(text: string): ResumeParse {
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const sections: string[] = [];
  const sectionOf: string[] = [];
  let current = "other";
  for (const line of lines) {
    const key = normLine(line);
    const rule = line.length <= 40 ? SECTION_RULES.find(([re]) => re.test(key)) : undefined;
    if (rule) { current = rule[1]; if (!sections.includes(current)) sections.push(current); }
    sectionOf.push(current);
  }
  const hasExperience = sections.includes("experience");

  // ---- Dated ranges: experience section (or running text when there is no experience heading), never education ----
  const ranges: Ranged[] = [];
  lines.forEach((line, i) => {
    const sec = sectionOf[i];
    if (sec === "education" || sec === "projects" || sec === "certifications" || sec === "summary") return;
    if (EDU_RE.test(line) && sec !== "experience") return;
    if (!hasExperience && sec !== "other") return;
    const r = readRange(line);
    if (!r) return;
    ranges.push({ start: r.start, end: r.end, line, experience: sec === "experience", current: r.current });
  });
  const rangeList = ranges.map((r) => ({ start: ym(r.start), end: r.current ? null : ym(r.end), inExperienceSection: r.experience }));

  // ---- Titles ----
  const titles: Fact<string>[] = [];
  const seenTitle = new Set<string>();
  const addTitle = (value: string, confidence: Confidence) => {
    const k = value.toLowerCase();
    if (!seenTitle.has(k) && titles.length < 5) { seenTitle.add(k); titles.push({ value, confidence }); }
  };
  lines.forEach((line, i) => {
    const sec = sectionOf[i];
    if (sec !== "experience" && (hasExperience || sec !== "other")) return;
    if (EDU_RE.test(line) && sec !== "experience") return;
    // The title as written on the line first ("Senior Data Analyst"); the taxonomy role only when the line gives none.
    if (TITLE_WORDS.test(line) && line.length <= 90) {
      const t = titleFromLine(line);
      if (t && TITLE_WORDS.test(t)) { addTitle(t, sec === "experience" ? "high" : "medium"); return; }
    }
    // A taxonomy role counts only on a short, title-like line. A sentence or project bullet that merely mentions a
    // role ("domain agents (physiotherapist, nutrition expert)") is not the person's job title.
    const titleLike = line.length <= 60 && line.split(/\s+/).length <= 8 && !/[:;(]/.test(line) && !/^[-*•·▪●]/.test(line) && !/[.!?]$/.test(line);
    if (!titleLike) return;
    const role = ALL_ROLES.find((r) => has(line.toLowerCase(), r));
    if (role) addTitle(role, sec === "experience" ? "high" : "medium");
  });

  // ---- Skills ----
  const skills: Fact<string>[] = [];
  const seenSkill = new Set<string>();
  const addSkill = (value: string, confidence: Confidence) => {
    const k = value.toLowerCase();
    if (!seenSkill.has(k) && skills.length < 40) { seenSkill.add(k); skills.push({ value, confidence }); }
  };
  lines.forEach((line, i) => {
    if (sectionOf[i] !== "skills") return;
    if (line.length <= 40 && SECTION_RULES.some(([re]) => re.test(normLine(line)))) return; // the heading itself
    line.split(/[,|•;\/]/).map((s) => s.replace(/^[-*\s]+/, "").trim()).filter((s) => s.length >= 2 && s.length <= 40).forEach((s) => addSkill(s, "high"));
  });
  const haystack = lines.join("\n").toLowerCase();
  for (const s of ALL_SKILLS) if (has(haystack, s)) addSkill(s, "medium");

  // ---- Location: the header (first lines) is where people state where they live ----
  const header = lines.slice(0, 12);
  const countries: Fact<string>[] = [];
  const locations: Fact<string>[] = [];
  for (const line of header) {
    const r = resolveLocation(line);
    if (r.scope === "country") for (const c of r.countries) if (!countries.some((x) => x.value === c)) countries.push({ value: c, confidence: "high" });
    for (const city of CITIES) if (has(line.toLowerCase(), city) && !locations.some((x) => x.value === city)) locations.push({ value: city, confidence: "high" });
  }

  // ---- Years ----
  const experienceRanges = ranges.filter((r) => r.experience || !hasExperience);
  let totalYears: Fact<number> | null = null;
  if (experienceRanges.length) {
    totalYears = { value: yearsFromMonths(mergedMonths(experienceRanges)), confidence: hasExperience ? "high" : "medium" };
  } else {
    const stated = STATED_YEARS.exec(text);
    if (stated) totalYears = { value: Math.min(50, Number(stated[1])), confidence: "medium" };
  }
  let fieldYears: Fact<number> | null = null;
  if (titles.length && experienceRanges.length) {
    const inField = experienceRanges.filter((r) => titles.some((t) => roleFit(t.value, r.line) >= 0.5 || has(r.line.toLowerCase(), t.value)));
    if (inField.length) fieldYears = { value: yearsFromMonths(mergedMonths(inField)), confidence: "medium" };
  }

  widenRoles(titles, haystack, totalYears?.value ?? null);
  const headline = titles[0] ? { value: titles[0].value, confidence: titles[0].confidence } : null;
  return { headline, titles, skills, locations, countries, totalYears, fieldYears, ranges: rangeList, sections };
}

const AI_SIGNAL = /\b(llms?|rag|langchain|llamaindex|openai|anthropic|claude|gpt-?\d*|generative ai|genai|gen ai|prompt engineering|vector (?:db|database|store)|embeddings?|hugging ?face|transformers?|fine-?tuning|ai agents?|agentic)\b/i;
const ML_SIGNAL = /\b(machine learning|deep learning|pytorch|tensorflow|scikit-?learn|mlops|nlp|computer vision)\b/i;
const SOFTWARE_TITLE = /\b(software|backend|frontend|full[- ]?stack|web|python|java|node|mobile|application|api)\b.*\b(engineer|developer)\b|\b(engineer|developer)\b/i;

/**
 * No-AI widening so a person is not boxed into the one title written on the resume: a seniority variant when the
 * years support it, and AI / ML roles when the resume shows that work. Suggestions only; the person confirms each.
 */
function widenRoles(titles: Fact<string>[], text: string, years: number | null): void {
  const seen = new Set(titles.map((t) => t.value.toLowerCase()));
  const add = (v: string) => { const k = v.toLowerCase(); if (!seen.has(k) && titles.length < 8) { seen.add(k); titles.push({ value: v, confidence: "medium" }); } };
  if (years !== null && years >= 5) {
    const lvl = "Senior";
    for (const t of [...titles]) {
      if (SENIOR_TITLE.test(t.value) || !SOFTWARE_TITLE.test(t.value) || /\b(intern|trainee)\b/i.test(t.value)) continue;
      add(`${lvl} ${t.value}`);
    }
    if (titles.some((t) => /software/i.test(t.value)) || /\bsoftware\b/i.test(text)) add("Senior Software Engineer");
  }
  if (AI_SIGNAL.test(text)) { add("AI Engineer"); add("Generative AI Engineer"); if (years !== null && years >= 5) add("Senior AI Engineer"); }
  else if (ML_SIGNAL.test(text)) add("Machine Learning Engineer");
}

/** Exposed for tests and the intake: senior titles that conflict with little experience. */
export const isSeniorTitle = (t: string) => SENIOR_TITLE.test(t);

/**
 * Adds what the AI reading suggests to the rule-based parse. AI roles go first (they look at the whole resume),
 * rule-found titles follow. Everything stays a suggestion: the person confirms each one in the questions.
 */
export function mergeAiRead(parse: ResumeParse, read: { roles: string[]; years: number | null; skills: string[]; cities: string[] }): void {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const titles: Fact<string>[] = [];
  const seen = new Set<string>();
  const add = (value: string, confidence: Confidence) => {
    const v = clean(value); const k = v.toLowerCase();
    if (v && !seen.has(k) && titles.length < 8) { seen.add(k); titles.push({ value: v, confidence }); }
  };
  read.roles.forEach((r) => add(r, "high"));
  parse.titles.forEach((t) => add(t.value, t.confidence));
  parse.titles = titles;
  parse.headline = titles[0] ?? parse.headline;
  const skillSeen = new Set(parse.skills.map((s) => s.value.toLowerCase()));
  for (const s of read.skills) { const v = clean(s); if (v && !skillSeen.has(v.toLowerCase()) && parse.skills.length < 40) { skillSeen.add(v.toLowerCase()); parse.skills.push({ value: v, confidence: "medium" }); } }
  if (!parse.totalYears && read.years !== null) parse.totalYears = { value: read.years, confidence: "medium" };
  const known = new Set(CITIES.map((c) => c.toLowerCase()));
  for (const c of read.cities) {
    const city = CITIES.find((x) => x.toLowerCase() === clean(c).toLowerCase());
    if (city && known.has(city.toLowerCase()) && !parse.locations.some((l) => l.value === city)) parse.locations.push({ value: city, confidence: "medium" });
  }
}
