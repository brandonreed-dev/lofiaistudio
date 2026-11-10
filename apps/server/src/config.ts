// Loaded before `loadEnv()` below: `.env` is the file `.env.example` tells an operator to create, and
// the flag readers (`LOFIAISTUDIO_CRAFT`, the storage dirs, the transport token) are all in `env` or in
// modules that read `process.env` at call time. Under the test runner this is a no-op.
import './loadDotEnv.js';
import { z } from 'zod';

/**
 * Zod-validated process configuration, resolved once at import.
 *
 * The server previously read `process.env` ad hoc in ~34 places, so a typo'd
 * value silently fell back to a default and only surfaced as a confusing
 * runtime error later. Here a bad value fails loudly at startup instead.
 *
 * Two semantics are deliberately preserved from the old inline reads:
 *  - an empty/whitespace variable counts as **unset** (matching `|| default`),
 *  - runtime endpoints stay optional, so each adapter keeps its own default
 *    unless the operator explicitly overrides it.
 *
 * Deliberately *not* here (they own their own lazy, call-time env reads):
 *  - `LOFIAI_API_SELF_ORIGIN` -> `services/selfOrigin.ts` (tests mutate it),
 *  - `LOFIAISTUDIO_CONFIG_DIR` -> `services/paths.ts` (must stay re-readable),
 *  - `LOFIAISTUDIO_LAUNCH_TOKEN` / `LOFIAISTUDIO_LAN` / `LOFIAISTUDIO_ALLOWED_HOSTS`
 *    -> `services/transportSecurity.ts` (read per request, so a test that sets the
 *    token after this module was imported still agrees with the server about it).
 */

/** Treat `KEY=` and `KEY="   "` as unset, matching the old `|| default` behavior. */
const blankAsUndefined = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const optionalText = z.preprocess(blankAsUndefined, z.string().optional());

const optionalPort = z.preprocess(blankAsUndefined, z.coerce.number().int().min(1).max(65535).optional());

/** Port the server binds to when `PORT` is unset. */
export const DEFAULT_PORT = 3001;

/** Origin the web app is served from; used for the CORS allowlist. */
export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';

const envSchema = z.object({
  PORT: optionalPort,
  FRONTEND_URL: optionalText,
  OLLAMA_ENDPOINT: optionalText,
  COMFYUI_ENDPOINT: optionalText,
  UNSLOTH_ENDPOINT: optionalText,
  UNSLOTH_API_KEY: optionalText,
  QWEN3_AUDIO_ENDPOINT: optionalText,
  DEFAULT_TEXT_MODEL: optionalText,
});

export type ServerEnv = z.infer<typeof envSchema>;

/**
 * Validate an environment bag. Exported so tests can exercise invalid input
 * without mutating the real `process.env`.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server configuration: ${details}`);
  }
  return parsed.data;
}

export const env = loadEnv();

/**
 * True under the test runner.
 *
 * Read once at import — `NODE_ENV`/`VITEST` do not change during a run. Used to
 * keep suite output quiet (see `services/logger.ts`) and to leave rate limiting off,
 * since a suite makes hundreds of requests from a single address.
 */
export const isTestEnv = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';

export const config = {
  port: env.PORT ?? DEFAULT_PORT,
  frontendUrl: env.FRONTEND_URL ?? DEFAULT_FRONTEND_URL,
  /**
   * Runtime endpoints. `undefined` means "not configured" — the caller must
   * leave the adapter's own default in place rather than substituting one.
   */
  runtimeEndpoints: {
    ollama: env.OLLAMA_ENDPOINT,
    comfyui: env.COMFYUI_ENDPOINT,
    unsloth: env.UNSLOTH_ENDPOINT,
    unslothApiKey: env.UNSLOTH_API_KEY,
    qwen3Audio: env.QWEN3_AUDIO_ENDPOINT,
  },
  defaultTextModel: env.DEFAULT_TEXT_MODEL,
} as const;
