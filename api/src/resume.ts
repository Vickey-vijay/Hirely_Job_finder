import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { ALL_ROLES, ALL_SKILLS, CITIES } from "./taxonomy.js";
import { norm } from "./match.js";
import { checkDocxZip } from "./zipcheck.js";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const MAX_RESUME_CHARS = 20_000;
export const EXTRACT_TIMEOUT_MS = 15_000;

// Worker file: the compiled .js in dist/, or the .ts source when running under tsx (dev and tests).
const IS_TS = import.meta.url.endsWith(".ts");
const WORKER_FILE = fileURLToPath(new URL(IS_TS ? "./resume-worker.ts" : "./resume-worker.js", import.meta.url));

/** Parses a PDF or DOCX in a worker thread. Rejects with "extract_timeout" after timeoutMs; a crash rejects with "extract_failed". */
function extractInWorker(kind: "pdf" | "docx", buf: Buffer, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_FILE, { workerData: { kind, buf }, execArgv: IS_TS ? ["--import", "tsx"] : [] });
    let settled = false;
    const finish = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); void worker.terminate(); fn(); } };
    const timer = setTimeout(() => finish(() => reject(new Error("extract_timeout"))), timeoutMs);
    worker.once("message", (m: { ok: boolean; text?: string; error?: string }) => {
      finish(() => (m.ok ? resolve(m.text ?? "") : reject(new Error(m.error ?? "extract_failed"))));
    });
    worker.once("error", () => finish(() => reject(new Error("extract_failed"))));
    worker.once("exit", () => finish(() => reject(new Error("extract_failed"))));
  });
}

/** Turns an uploaded PDF, DOCX or TXT into plain text. The file itself is never written to disk. */
export async function extractResumeText(buf: Buffer, filename: string, opts: { timeoutMs?: number } = {}): Promise<string> {
  const name = filename.toLowerCase();
  let text = "";
  if (name.endsWith(".pdf") || buf.subarray(0, 5).toString("latin1") === "%PDF-") {
    text = await extractInWorker("pdf", buf, opts.timeoutMs ?? EXTRACT_TIMEOUT_MS);
  } else if (name.endsWith(".docx")) {
    checkDocxZip(buf); // refuse zip bombs before any parser opens the file
    text = await extractInWorker("docx", buf, opts.timeoutMs ?? EXTRACT_TIMEOUT_MS);
  } else if (name.endsWith(".txt")) {
    text = buf.toString("utf8");
  } else {
    throw new Error("unsupported_file");
  }
  text = text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 80) throw new Error("empty_resume"); // scanned image PDFs have no text layer
  return text.slice(0, MAX_RESUME_CHARS);
}

export type ResumeGuess = { roles: string[]; skills: string[]; locations: string[]; experienceYears: number; headline: string };

/** Reads likely skills, roles, cities and years of experience out of resume text with simple rules (no AI). */
export function guessFromResume(text: string): ResumeGuess {
  const hay = norm(text);
  const has = (term: string) => {
    const t = norm(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z0-9])${t}(?![a-z0-9+#])`).test(hay);
  };
  const skills = ALL_SKILLS.filter(has).slice(0, 25);
  const roles = ALL_ROLES.filter(has).slice(0, 3);
  const locations = CITIES.filter(has).slice(0, 3);

  let years = 0;
  const stated = /(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years|yrs)(?:\s+of)?\s+(?:total\s+|overall\s+|relevant\s+|professional\s+|work\s+)?(?:experience|exp)/i.exec(text);
  if (stated) years = Number(stated[1]);
  else {
    // Fall back to the span of years mentioned, e.g. "2019 - 2023" or "2021 - Present".
    const now = new Date().getFullYear();
    const found = [...text.matchAll(/\b(20[0-3]\d|19[89]\d)\b/g)].map((m) => Number(m[1])).filter((y) => y <= now);
    if (found.length >= 2 && /experience|employment|work history/i.test(text)) {
      years = Math.max(0, Math.min(40, (/(present|current|till date|now)/i.test(text) ? now : Math.max(...found)) - Math.min(...found) - 3));
    }
  }
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l.length > 3 && l.length < 80) ?? "";
  return { roles, skills, locations, experienceYears: Math.min(40, Math.round(years * 10) / 10), headline: roles[0] ?? firstLine };
}
