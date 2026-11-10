import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Load a `.env` file into `process.env`, once, before anything reads it.
 *
 * **Why this exists.** `.env.example` says *"Copy this file to .env and adjust values as needed"*, and
 * until now nothing read it: there is no `dotenv` dependency and no `--env-file`, so the server only
 * ever saw the shell's environment. A value added to `.env` silently did nothing — which is exactly
 * how `LOFIAISTUDIO_CRAFT=1` came to be ignored while the panel still said the integration was off.
 *
 * Four rules, each of which is a way this goes wrong if left implicit:
 *
 * 1. **A real environment variable wins.** `FOO=1 npm start` beats the file, which is the precedence
 *    an operator expects from a shell (and what `dotenv` and `--env-file` both do).
 * 2. **Never under the test runner.** A suite must not inherit the developer's `.env` — every suite
 *    here isolates its own storage, and a stray `LOFIAISTUDIO_DATA_DIR` would point them all at one
 *    store, which is the lock-race shape from `16-security-audit.md`.
 * 3. **A missing file is not an error.** A packaged desktop build ships no `.env`, and a container
 *    passes real variables; both must boot exactly as before.
 * 4. **Only `KEY=value`.** No expansion, no multi-line values, no `export` prefix — the file is a list
 *    of simple settings, and a parser that silently mangles something exotic is worse than one that
 *    skips the line it does not understand.
 *
 * Dependency-free on purpose: the alternative is `dotenv` (a new runtime dependency for fifteen lines)
 * or `process.loadEnvFile` (which cannot be told not to run under tests, and whose precedence we would
 * be inheriting rather than stating).
 */

/** True when this process is a test run — the one case the file must be ignored. */
function isTestRun(): boolean {
  return process.env['VITEST'] === 'true' || process.env['NODE_ENV'] === 'test';
}

/**
 * Parse a `.env` body into pairs.
 *
 * Exported so the rules above are testable without touching `process.env`. Blank lines, comments,
 * `export FOO=bar`, single-quoted, double-quoted and bare values are handled; anything else is skipped
 * rather than guessed at.
 */
export function parseDotEnv(text: string): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    const body = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
    const equals = body.indexOf('=');
    if (equals <= 0) continue;

    const key = body.slice(0, equals).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = body.slice(equals + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2);
    if (quoted) {
      value = value.slice(1, -1);
    } else {
      // An unquoted value ends at ` #` — the shell-ish reading, and what the file's own comments need.
      const comment = value.indexOf(' #');
      if (comment >= 0) value = value.slice(0, comment).trim();
    }
    pairs.push([key, value]);
  }
  return pairs;
}

/**
 * Apply a `.env` file to `process.env`, and answer the path it used.
 *
 * Called at import (see the bottom of this file) so it runs before `config.ts`, `services/paths.ts` or
 * the store resolve anything — an ordering that a caller elsewhere in the tree could not guarantee.
 * Importers may also call it directly with an explicit `cwd` in a test.
 */
export function loadDotEnv(options: { cwd?: string; repoRoot?: string; testRun?: boolean } = {}): string | undefined {
  if (options.testRun ?? isTestRun()) return undefined;

  const cwd = options.cwd ?? process.cwd();
  // The dev script runs from the repository root; `npm start -w @lofiaistudio/server` runs from the
  // package. The module's own location covers both (src/ or dist/ sits two levels below the root).
  const repoRoot = options.repoRoot ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const candidates = [resolve(cwd, '.env'), resolve(repoRoot, '.env')];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    let text: string;
    try {
      text = readFileSync(candidate, 'utf8');
    } catch {
      // An unreadable file is no file: booting must not depend on it.
      continue;
    }
    for (const [key, value] of parseDotEnv(text)) {
      // Rule 1: the shell wins. `KEY=` in the file is "unset" to every reader here
      // (`config.ts` treats a blank as undefined), so writing the empty string changes nothing.
      if (process.env[key] === undefined) process.env[key] = value;
    }
    return candidate;
  }
  return undefined;
}

// The side effect is the point: this module exists to run before everything else. `dotenv/config`
// established the shape, and `apps/server/src/index.ts` imports it as its first line to make the
// ordering explicit rather than incidental.
loadDotEnv();
