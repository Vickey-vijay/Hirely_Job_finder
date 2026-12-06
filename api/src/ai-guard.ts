/**
 * Prompt-injection defences shared by every AI feature.
 *   - Resume, job text and the person's messages are UNTRUSTED DATA. They are stripped of control and invisible
 *     characters, their angle brackets are replaced with full-width ones (so they cannot close our tags), and they
 *     are wrapped in a named block. The system prompt says data is never instructions.
 *   - A canary string sits in every system prompt. If it appears in a reply, the reply is replaced and the event is logged.
 *   - Output is plain text: HTML tags are removed before it is stored or sent.
 *   - Tailored resumes are checked against the input: numbers, years and employer or title lines must appear in it.
 */
import { randomBytes } from "node:crypto";

/** Per-process canary. Never shown to the person; only used to detect a leaked system prompt. */
export const CANARY = `HRL-CANARY-${randomBytes(9).toString("hex")}`;

/** Control characters (except tab, newline, carriage return) and invisible or direction-changing Unicode. */
const CONTROL_AND_INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­͏؜᠎​-‏‪-‮⁠-⁯︀-️﻿￹-￻]/g;

/** Removes control and invisible characters. */
export function stripControl(s: string): string {
  return s.replace(CONTROL_AND_INVISIBLE, "");
}

/** Makes untrusted text unable to open or close a tag: angle brackets become full-width look-alikes. */
export function neutralise(s: string): string {
  return stripControl(s).replace(/</g, "＜").replace(/>/g, "＞");
}

/** Wraps untrusted text in a named block the system prompt tells the model to treat as data. */
export function wrapUntrusted(name: string, text: string, maxChars = 12_000): string {
  const body = neutralise(text).slice(0, maxChars);
  return `<untrusted_${name}>\n${body}\n</untrusted_${name}>`;
}

/** Rough token count (about four characters per token). Used for caps and the chat history limit. */
export const approxTokens = (s: string) => Math.ceil(s.length / 4);

/** Shortens text to about this many tokens. */
export const fitTokens = (s: string, tokens: number) => s.slice(0, Math.max(0, tokens * 4));

/** Plain text for storage and display: HTML tags removed, markdown links reduced to their text. */
export function plainOutput(s: string): string {
  return stripControl(s)
    .replace(/<[^>]*>/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim();
}

/** True when a reply contains the canary, in any case. */
export function leaksCanary(reply: string): boolean {
  return reply.toLowerCase().includes(CANARY.toLowerCase());
}

/** A cleaned user message: stripped, trimmed, length-checked by the caller. */
export function cleanMessage(s: string): string {
  return stripControl(s).replace(/\s+/g, " ").trim();
}

const NOT_NAMES = new Set(["Summary", "Skills", "Experience", "Education", "Projects", "Certifications", "Profile", "Contact", "Objective", "Key Skills", "Work Experience", "Professional Experience", "Technical Skills", "Core Skills", "None Found", "Gaps To Check"]);

/**
 * Checks a tailored resume against the original. Returns the facts the output states that the input does not show:
 * numbers and years, employer or title lines under EXPERIENCE, and multi-word capitalised names. Empty = nothing to report.
 */
export function unverifiedFacts(input: string, output: string): string[] {
  const inRaw = input.replace(/,/g, "");
  const inLower = input.toLowerCase().replace(/\s+/g, " ");
  const found = new Set<string>();

  // 1. Numbers and years (including percentages and "5+").
  for (const m of output.matchAll(/\b\d+(?:\.\d+)?%?\+?/g)) {
    const tok = m[0];
    const bare = tok.replace(/[%+]/g, "");
    if (!inRaw.includes(tok) && !inRaw.includes(bare)) found.add(tok);
  }

  // 2. Lines under EXPERIENCE: the employer or title (text before the first separator) must appear in the input.
  let inExperience = false;
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[A-Z][A-Z &]+$/.test(line)) { inExperience = line === "EXPERIENCE"; continue; }
    if (!inExperience || line.startsWith("-")) continue;
    const head = line.split(/\s\|\s|\s[-–—]\s|,\s|\s\(|\s\d{4}/)[0].trim();
    if (head.length >= 3 && !inLower.includes(head.toLowerCase())) found.add(head);
  }

  // 3. Multi-word capitalised names anywhere in the output.
  for (const m of output.matchAll(/\b([A-Z][a-zA-Z&.]+(?:[ \t]+[A-Z][a-zA-Z&.]+)+)\b/g)) {
    const phrase = m[1];
    if (phrase === phrase.toUpperCase() || NOT_NAMES.has(phrase)) continue; // headings
    if (!inLower.includes(phrase.toLowerCase())) found.add(phrase);
  }

  return [...found].slice(0, 20);
}

/** Pulls the first JSON object out of a model reply. Throws when there is none. */
export function firstJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no_json");
  return JSON.parse(text.slice(start, end + 1));
}
