import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { adjustBudget, allocate, ceilingPaise, release, reserveBudget } from "./credits.js";
import { costPaise } from "./llm.js";
import { AI_ACTIONS_PER_HOUR } from "./plans.js";
import { recordEvent } from "./launch/analytics.js";

/** Each person may start at most this many AI actions in any rolling 24 hours. */
const AI_ACTIONS_PER_DAY = 100;

/**
 * Every AI call goes through here, in this order:
 *   1. rate limit: at most AI_ACTIONS_PER_HOUR actions per person per hour (failed ones count too)
 *   2. reserve the worst-case spend against this month's global ceiling (ai_paused when it is hit)
 *   3. reserve the credits, soonest-expiring first (insufficient_credits when there are not enough)
 *   4. run the model call
 *   5. commit the real spend and the credits, or release both when the call failed or gave nothing usable
 * Credits are charged only after a successful answer; a blocked reply (canary) is not charged.
 */

export type AiError = "rate_limited" | "ai_paused" | "insufficient_credits" | "ai_failed";
export type AiOutcome<T> = { ok: true; value: T; charged: boolean } | { ok: false; error: AiError };

/**
 * At most this many AI calls per person run at the same moment. The hourly and daily limits are read before each
 * ledger row is written, so a burst of parallel requests could pass them together. This closes that gap in-process.
 */
export const MAX_CONCURRENT_AI_PER_USER = 3;
const inFlight = new Map<string, number>();

export async function runAi<T>(
  db: Db, cfg: Config, userId: string, feature: string, credits: number,
  caps: { input: number; output: number },
  run: () => Promise<{ value: T; tokensIn: number; tokensOut: number; charge?: boolean }>,
): Promise<AiOutcome<T>> {
  const busy = inFlight.get(userId) ?? 0;
  if (busy >= MAX_CONCURRENT_AI_PER_USER) return { ok: false, error: "rate_limited" };
  inFlight.set(userId, busy + 1);
  try {
    return await runAiOnce(db, cfg, userId, feature, credits, caps, run);
  } finally {
    const left = (inFlight.get(userId) ?? 1) - 1;
    if (left <= 0) inFlight.delete(userId); else inFlight.set(userId, left);
  }
}

async function runAiOnce<T>(
  db: Db, cfg: Config, userId: string, feature: string, credits: number,
  caps: { input: number; output: number },
  run: () => Promise<{ value: T; tokensIn: number; tokensOut: number; charge?: boolean }>,
): Promise<AiOutcome<T>> {
  const recent = await db.query<{ n: string }>("select count(*)::text as n from ai_ledger where user_id = $1 and created_at > now() - interval '1 hour'", [userId]);
  if (Number(recent[0]?.n ?? 0) >= AI_ACTIONS_PER_HOUR) return { ok: false, error: "rate_limited" };
  const today = await db.query<{ n: string; spent: string }>(
    `select count(*) filter (where user_id = $1)::text as n,
            coalesce(sum(case when status = 'committed' then est_cost_paise else reserved_cost_paise end), 0)::text as spent
     from ai_ledger where status in ('reserved', 'committed') and created_at > now() - interval '24 hours'`, [userId]);
  if (Number(today[0]?.n ?? 0) >= AI_ACTIONS_PER_DAY) return { ok: false, error: "rate_limited" };

  const usdInr = cfg.llm?.usdInr ?? 90;
  const month = new Date().toISOString().slice(0, 7);
  const reserved = costPaise(caps.input, caps.output, usdInr);
  // Global daily cap (rolling 24 hours): when the day's spend reaches it, every person's AI pauses.
  if (Number(today[0]?.spent ?? 0) + reserved > cfg.aiDailyCapRs * 100) return { ok: false, error: "ai_paused" };
  const row = (await db.query<{ id: string }>(
    "insert into ai_ledger (user_id, feature, status, credits, reserved_cost_paise, month) values ($1, $2, 'reserved', $3, $4, $5) returning id",
    [userId, feature, credits, reserved, month]))[0];

  const finish = async (status: "released" | "committed", extra: { tokensIn?: number; tokensOut?: number; est?: number } = {}) => {
    await db.query(
      "update ai_ledger set status = $2, tokens_in = $3, tokens_out = $4, est_cost_paise = $5, updated_at = now() where id = $1",
      [row.id, status, extra.tokensIn ?? 0, extra.tokensOut ?? 0, extra.est ?? 0]);
  };

  // 2. Global ceiling
  const ceiling = await ceilingPaise(db);
  if (!(await reserveBudget(db, month, reserved, ceiling))) {
    await finish("released");
    return { ok: false, error: "ai_paused" };
  }
  // 3. Credits
  const allocs = await allocate(db, userId, credits);
  if (!allocs) {
    await adjustBudget(db, month, -reserved);
    await finish("released");
    return { ok: false, error: "insufficient_credits" };
  }
  await db.query("update ai_ledger set allocations = $2::jsonb where id = $1", [row.id, JSON.stringify(allocs)]);

  // 4. The call
  let out: Awaited<ReturnType<typeof run>>;
  try {
    out = await run();
  } catch {
    await release(db, allocs);
    await adjustBudget(db, month, -reserved);
    await finish("released");
    return { ok: false, error: "ai_failed" };
  }

  // 5. Commit or release
  const actual = costPaise(out.tokensIn, out.tokensOut, usdInr);
  await adjustBudget(db, month, actual - reserved);
  if (out.charge === false) {
    await release(db, allocs);
    await finish("released", { tokensIn: out.tokensIn, tokensOut: out.tokensOut, est: actual });
    return { ok: true, value: out.value, charged: false };
  }
  await finish("committed", { tokensIn: out.tokensIn, tokensOut: out.tokensOut, est: actual });
  await recordEvent(db, userId, "ai_used", { feature }).catch(() => {}); // product usage, whitelisted feature name only
  return { ok: true, value: out.value, charged: true };
}
