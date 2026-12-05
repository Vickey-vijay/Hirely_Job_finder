import { api } from "./api";

/**
 * Client-side privacy helpers. No third-party scripts, no cookies, no local identifiers.
 * - routeName: the page name without ids or query strings, so no personal id leaves the browser.
 * - scrub: removes email-like and token-like text before an error message is sent.
 * - track: browser events only, and only when Do Not Track and Global Privacy Control are off.
 * - installErrorReporting: sends uncaught errors to /api/client-errors (server scrubs again, caps at 500 characters).
 */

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

export function browserAsksNoTracking(): boolean {
  return !analyticsAllowed();
}

/** Sends one browser event. Refused quietly when the browser asks for no tracking. */
export function track(name: "page_view" | "apply_link_click" | "whatsapp_pay_click", props?: { route?: string; plan?: string }) {
  if (!analyticsAllowed()) return;
  api.launch.event(name, props).catch(() => { /* analytics never shows an error to the person */ });
}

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
