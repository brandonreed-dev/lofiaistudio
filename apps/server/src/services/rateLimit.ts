import rateLimit from 'express-rate-limit';

/**
 * Rate limiting for the endpoints where guessing is the attack: the two auth entry
 * points and the public webhook trigger.
 *
 * Three deliberate choices:
 * - **off unless enabled by the environment** — `LOFIAISTUDIO_DISABLE_RATE_LIMIT=1`
 *   is set by the test runner (see `vitest.config.ts`), because a suite makes
 *   hundreds of requests from one address and would otherwise trip its own limiter.
 *   Keeping it in the environment rather than keyed off `isTestEnv` means the limiter
 *   itself is still testable: a test can clear the variable and mount it directly.
 * - **IP-keyed**, which for a loopback app means "this machine". The goal is to make
 *   an unattended brute-force loop expensive, not to tell users apart.
 * - **no `trust proxy`** — the server is reached directly, and honouring
 *   `X-Forwarded-For` would let a caller choose its own bucket.
 */

export interface RateLimitRule {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per window per address. */
  limit: number;
  /** Message returned with the 429, in the API's usual envelope. */
  message: string;
}

/** True when limiting is switched off for this process. */
export function rateLimitDisabled(): boolean {
  return process.env.LOFIAISTUDIO_DISABLE_RATE_LIMIT === '1';
}

/** Build a limiter for one rule. Exported so tests can mount it directly. */
export function createRateLimit(rule: RateLimitRule) {
  return rateLimit({
    windowMs: rule.windowMs,
    limit: rule.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => rateLimitDisabled(),
    handler: (_req, res) => {
      res.status(429).json({ success: false, error: rule.message });
    },
  });
}

/**
 * Login and register.
 *
 * Ten attempts per address per quarter hour: enough for a mistyped password or two,
 * far too few to walk a wordlist. The app is single-user on a laptop, so a lockout
 * that requires waiting is a better failure than an unlimited guessing oracle.
 */
export function authRateLimit() {
  return createRateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: 'Too many sign-in attempts. Wait a few minutes and try again.',
  });
}

/**
 * Public webhook triggers.
 *
 * A burst allowance rather than a security boundary: the endpoint exists to be called
 * by other tools, and the per-launch token is what actually gates it.
 */
export function webhookRateLimit() {
  return createRateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    message: 'Too many webhook triggers. Slow down and try again.',
  });
}
