import { api } from "./api";

/**
 * Client-side privacy helpers. No third-party scripts, no cookies, no local identifiers.
 * - pageName: one of the server's fixed page names, so no id or query string leaves the browser.
 * - usage events (POST /api/t): page_view, click, ai_open, plan_view, signup_start. A click sends only the fixed
 *   data-t slug of the button or link, never its text or any input value. Batched, at most 20 per call.
 * - nothing is sent with Do Not Track or Global Privacy Control, or when the person has switched feature records off.
 * - scrub / installErrorReporting: error messages with email-like and token-like text removed.
 */

const PAGES: Record<string, string> = {
  "": "home", dashboard: "dashboard", jobs: "matches", profile: "profile", plans: "plans", pricing: "plans", settings: "settings",
  account: "account", admin: "admin", receipts: "receipts", welcome: "intake", ai: "ai", ask: "ai", privacy: "privacy",
  terms: "terms", contact: "contact", refunds: "refunds",
};
export const pageName = (path: string): string => PAGES[path.split(/[?#]/)[0].split("/")[1] ?? ""] ?? "other";

const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[A-Za-z0-9_-]{20,})$/i;

export function routeName(path: string): string {
  const clean = path.split(/[?#]/)[0] || "/";
  const parts = clean.split("/").filter(Boolean).map((p) => (ID_SEGMENT.test(p) ? ":id" : p));
  return `/${parts.join("/")}`;
}

export function scrub(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/[A-Za-z0-9_\-.]{24,}/g, "[token]")
    .slice(0, 500);
}

/** True unless the browser asks not to be tracked. */
export function analyticsAllowed(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return navigator.doNotTrack !== "1" && nav.globalPrivacyControl !== true;
}

export const browserAsksNoTracking = (): boolean => !analyticsAllowed();

/* ---------- Usage events ---------- */

export type UsageName = "page_view" | "click" | "ai_open" | "plan_view" | "signup_start";
type UsageEvent = { n: UsageName; p: { el?: string; route: string } };

const MAX_BATCH = 20;
const SLUG = /^[a-z0-9_.-]{1,60}$/;
let queue: UsageEvent[] = [];
let timer = 0;
/** null = not known yet (signed in, setting still loading): events wait. false = opted out: events are dropped. */
let consent: boolean | null = null;

export function setUsageConsent(value: boolean | null) {
  consent = value;
  if (value === false) queue = [];
  else if (value === true) schedule();
}

export function usage(n: UsageName, el?: string) {
  if (consent === false || !analyticsAllowed()) return;
  queue.push({ n, p: { ...(el && SLUG.test(el) ? { el } : {}), route: pageName(window.location.pathname) } });
  if (queue.length > 100) queue = queue.slice(-100); // never grows without limit
  if (queue.length >= MAX_BATCH) flush(); else schedule();
}

function schedule() {
  if (!timer && queue.length) timer = window.setTimeout(flush, 4000);
}

export function flush() {
  window.clearTimeout(timer);
  timer = 0;
  if (consent !== true || !analyticsAllowed()) return;
  while (queue.length) {
    const body = JSON.stringify({ events: queue.splice(0, MAX_BATCH) });
    const sent = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/t", new Blob([body], { type: "application/json" }));
    if (!sent) fetch("/api/t", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, credentials: "same-origin" }).catch(() => {});
  }
}

/** Call once at start-up: clicks on [data-t] buttons and links, and a flush when the page is hidden. */
export function installUsage() {
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.("button[data-t], a[data-t]")?.getAttribute("data-t");
    if (el) usage("click", el);
  }, true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", flush);
}

/** Server-side feature event (existing endpoint). Refused quietly when the browser asks for no tracking. */
export function track(name: "page_view" | "apply_link_click" | "whatsapp_pay_click", props?: { route?: string; plan?: string }) {
  if (!analyticsAllowed()) return;
  api.launch.event(name, props).catch(() => { /* analytics never shows an error to the person */ });
}

/* ---------- Error reports ---------- */

let sent = 0;
const MAX_PER_LOAD = 10;

function report(message: string, source: "window" | "promise" | "boundary") {
  if (sent >= MAX_PER_LOAD) return;
  sent += 1;
  api.launch.reportError({ message: scrub(message || "Unknown error"), source, route: routeName(window.location.pathname) }).catch(() => {});
}

/** Call once at start-up. Errors are reported with a page name only. */
export function installErrorReporting() {
  window.addEventListener("error", (e) => report(e.message || String(e.error ?? "Error"), "window"));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    report(r instanceof Error ? r.message : typeof r === "string" ? r : "Unhandled promise rejection", "promise");
  });
}

/** Used by the error boundary. */
export function reportBoundary(err: unknown) {
  report(err instanceof Error ? err.message : "Render error", "boundary");
}
