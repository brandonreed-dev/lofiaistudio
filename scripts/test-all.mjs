#!/usr/bin/env node
/**
 * `npm test` entry point.
 *
 * Runs each workspace's suite with that workspace as the working directory —
 * which is what vite/vitest expect for config, aliases and jsdom setup — and
 * stops at the first failure so the output stays readable.
 *
 * A Node parent (rather than `npm run test --workspaces`) is deliberate: on this
 * Windows setup npm's own script shell leaves vitest unable to match its workers'
 * paths, so every file fails with "Vitest failed to find the runner". Spawning
 * from Node avoids that layer entirely. See `scripts/vitest.mjs` for the related
 * drive-letter normalisation.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeDriveLetter } from './win-paths.mjs';

const repoRoot = normalizeDriveLetter(dirname(dirname(fileURLToPath(import.meta.url))));
const workspaces = ['apps/server', 'apps/web', 'apps/desktop', 'apps/mobile', 'packages/shared'];
/** vitest args passed through unchanged (`run`, `--coverage`, …). */
const vitestArgs = process.argv.slice(2);

let failures = 0;

for (const workspace of workspaces) {
  process.stdout.write(`\n▶ ${workspace}\n`);
  const result = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'vitest.mjs'), ...vitestArgs], {
    cwd: normalizeDriveLetter(join(repoRoot, workspace)),
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Could not run ${workspace}: ${result.error.message}`);
    failures += 1;
    continue;
  }
  if (result.status !== 0) failures += 1;
}

process.exit(failures === 0 ? 0 : 1);
