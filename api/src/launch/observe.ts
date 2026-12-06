import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Db } from "../db.js";

/**
 * Observability. Rules:
 *   - every response carries X-Request-Id; a caller-supplied id is used only if it matches REQUEST_ID_RE
 *   - one JSON log line per request: method, route pattern, status, duration. No query string, body, email,
 *     token or cookie is ever logged
 *   - errors go to the error_events table (server and browser), scrubbed and cut to 500 characters
 */

export const REQUEST_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
export const VERSION: string = (() => {
  try { return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version as string; } catch { return "unknown"; }
})();

export const requestIdFrom = (incoming: string | undefined) => (incoming && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID());

/** Removes email addresses, long token-like strings and control characters; cuts to max characters. */
export function scrub(text: unknown, max = 500): string {
  const s = String(text ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/[A-Za-z0-9_\-.]{32,}/g, "[token]");
  return s.slice(0, max);
}

export function logLine(fields: Record<string, unknown>) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level: "info", ...fields }));
}

/** Request id on every response, and one log line when the response finishes. Mounted first. */
export function requestLogger(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const id = requestIdFrom(req.get("x-request-id"));
    res.locals.requestId = id;
    res.setHeader("X-Request-Id", id);
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const route = req.route?.path ? String(req.route.path) : "(unmatched)";
      logLine({
        event: "request", id, method: req.method, route, status: res.statusCode,
        ms: Math.round(Number(process.hrtime.bigint() - started) / 1e5) / 10,
      });
    });
    next();
  };
}

/** Writes a server error to the error table. Never throws: logging must not break the response. */
export async function recordServerError(db: Db | undefined, err: unknown, requestId: string | undefined, route: string, status: number) {
  const message = scrub((err as Error)?.message ?? err);
  logLine({ event: "error", id: requestId, route, status, message });
  // Only server errors are stored. Client mistakes (404s, bad bodies) are logged, not stored, so scanners cannot fill the table.
  if (!db || status < 500) return;
  try {
    await db.query("insert into error_events (source, request_id, route, status, message) values ('server', $1, $2, $3, $4)", [requestId ?? null, route.slice(0, 120), status, message]);
  } catch { /* the error table is best-effort */ }
}

export const CLIENT_ERROR_SOURCES = ["window", "promise", "boundary"] as const;

export async function recordBrowserError(db: Db, o: { message: unknown; source: string; route: string }) {
  const source = (CLIENT_ERROR_SOURCES as readonly string[]).includes(o.source) ? o.source : "window";
  const route = /^[a-z_]{1,40}$/.test(o.route) ? o.route : "other";
  await db.query("insert into error_events (source, route, status, message) values ('browser', $1, null, $2)", [`${route}:${source}`, scrub(o.message)]);
}

/** Cheap health check: one SELECT and the last successful job collection. Reveals nothing sensitive. */
export async function health(db: Db | undefined): Promise<{ status: number; body: Record<string, unknown> }> {
  // Public answer: only ok and db. The version and collection time are not shown to anonymous visitors.
  if (!db) return { status: 200, body: { ok: true, db: "none" } };
  try {
    await db.query("select 1");
    return { status: 200, body: { ok: true, db: "ok" } };
  } catch {
    return { status: 503, body: { ok: false, db: "down" } };
  }
}
