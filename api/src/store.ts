import type { Db } from "./db.js";

export type User = { id: string; email: string; name: string; picture: string | null; isAdmin: boolean; sessionVersion: number };
export type Profile = { sub: string; email: string; name: string; picture?: string };
export type Challenge = { id: string; codeHash: string; attempts: number };

type UserRow = User;
const COLS = 'id, email, name, picture, is_admin as "isAdmin", session_version as "sessionVersion"';

/**
 * A starting display name from an email address: letters only from the part before @ ("qa.user.1796491157" gives
 * "qa user"). The raw handle is never shown on every page. Onboarding and Settings let the person change it.
 */
export function displayNameFromEmail(email: string): string {
  const letters = email.split("@")[0].replace(/[^A-Za-z\s]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return letters.length >= 2 ? letters : "Friend";
}

/** Thrown when a Google account tries to sign in to an email that is already linked to a different Google account. */
export class GoogleAccountConflict extends Error {
  constructor() { super("google_account_conflict"); }
}

export type Store = ReturnType<typeof createStore>;

export function createStore(db: Db) {
  const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params))[0];

  return {
    /**
     * Google sign-in: match by Google id; else link to an existing user with the same (Google-verified) email,
     * but only if that account has no Google id yet. An account already linked to another Google id is refused.
     */
    async upsertFromGoogle(p: Profile, termsVersion: string): Promise<User> {
      const email = p.email.toLowerCase();
      const bySub = await one<UserRow>(
        `update users set name = $2, picture = $3, last_login_at = now(),
           terms_version = coalesce(terms_version, $4), terms_accepted_at = coalesce(terms_accepted_at, now())
         where google_sub = $1 returning ${COLS}`,
        [p.sub, p.name, p.picture ?? null, termsVersion],
      );
      if (bySub) return bySub;
      const linked = await one<UserRow>(
        `insert into users (email, name, picture, google_sub, email_verified_at, terms_version, terms_accepted_at)
         values ($1, $2, $3, $4, now(), $5, now())
         on conflict (email) do update set
           google_sub = excluded.google_sub,
           picture = coalesce(users.picture, excluded.picture),
           email_verified_at = coalesce(users.email_verified_at, now()),
           terms_version = coalesce(users.terms_version, excluded.terms_version),
           terms_accepted_at = coalesce(users.terms_accepted_at, excluded.terms_accepted_at),
           last_login_at = now()
         where users.google_sub is null
         returning ${COLS}`,
        [email, p.name, p.picture ?? null, p.sub, termsVersion],
      );
      if (!linked) throw new GoogleAccountConflict(); // the email exists and belongs to another Google account
      return linked;
    },

    /** Email-code sign-in: the code proved ownership of the address, so mark it verified. */
    async upsertFromEmail(emailRaw: string, termsVersion: string): Promise<User> {
      const email = emailRaw.toLowerCase();
      return (await one<UserRow>(
        `insert into users (email, name, email_verified_at, terms_version, terms_accepted_at) values ($1, $2, now(), $3, now())
         on conflict (email) do update set
           email_verified_at = coalesce(users.email_verified_at, now()),
           terms_version = coalesce(users.terms_version, excluded.terms_version),
           terms_accepted_at = coalesce(users.terms_accepted_at, excluded.terms_accepted_at),
           last_login_at = now()
         returning ${COLS}`,
        [email, displayNameFromEmail(email), termsVersion],
      ))!;
    },

    async get(id: string): Promise<User | undefined> {
      return one<UserRow>(`select ${COLS} from users where id = $1`, [id]);
    },

    /** Logout: every session token issued before this call stops working. */
    async bumpSession(id: string) {
      await db.query("update users set session_version = session_version + 1 where id = $1", [id]);
    },

    /** Replaces any open challenge for this address with a new one. */
    async createChallenge(email: string, codeHash: string, ttlMinutes: number) {
      await db.query("update email_challenges set consumed_at = now() where email = $1 and consumed_at is null", [email]);
      await db.query(
        "insert into email_challenges (email, code_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))",
        [email, codeHash, ttlMinutes],
      );
    },

    /** Email codes created in the last N minutes for this address. */
    async recentChallengeCount(email: string, minutes: number): Promise<number> {
      const r = await one<{ n: string }>(
        "select count(*)::text as n from email_challenges where email = $1 and created_at > now() - make_interval(mins => $2)",
        [email, minutes],
      );
      return Number(r?.n ?? 0);
    },

    /** Email codes created in the last N hours, across all addresses (the daily cap). */
    async codesSentSince(hours: number): Promise<number> {
      const r = await one<{ n: string }>("select count(*)::text as n from email_challenges where created_at > now() - make_interval(hours => $1)", [hours]);
      return Number(r?.n ?? 0);
    },

    /**
     * Counts one attempt on the open code for this address, in a single statement, and returns the new count.
     * Doing the increment before the comparison means parallel guesses cannot all slip under the limit.
     */
    async claimAttempt(email: string): Promise<Challenge | undefined> {
      return one<Challenge>(
        `update email_challenges set attempts = attempts + 1
         where id = (select id from email_challenges where email = $1 and consumed_at is null and expires_at > now()
                     order by created_at desc limit 1)
         returning id, code_hash as "codeHash", attempts`,
        [email],
      );
    },

    /** Failed or used attempts summed over every code this address had in the last N minutes. */
    async attemptsSince(email: string, minutes: number): Promise<number> {
      const r = await one<{ n: string }>(
        "select coalesce(sum(attempts), 0)::text as n from email_challenges where email = $1 and created_at > now() - make_interval(mins => $2)",
        [email, minutes],
      );
      return Number(r?.n ?? 0);
    },

    async consumeChallenge(id: string) { await db.query("update email_challenges set consumed_at = now() where id = $1", [id]); },
  };
}
