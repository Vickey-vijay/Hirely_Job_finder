import { TERMS_VERSION } from "../src/legal.js";

/**
 * Sign-in needs the current Terms version. Tests add it to sign-in requests, so each test can focus on what it checks.
 * A test that wants the refusal sends its own body and skips this helper.
 */
export function withTerms(path: string, body: unknown): unknown {
  if (/\/api\/auth\/(google|email\/verify)$/.test(path) && body && typeof body === "object") {
    return { acceptedTerms: true, termsVersion: TERMS_VERSION, confirmedAge18: true, ...(body as object) };
  }
  return body;
}
