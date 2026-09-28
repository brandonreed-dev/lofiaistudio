#!/usr/bin/env node
/**
 * Vitest launcher used by the workspace `test` scripts.
 *
 * It normalises the drive letter of the working directory *and* of the vitest
 * entry point before booting vitest. Vitest resolves test files to `file://`
 * URLs and matches them against the modules its workers loaded, so `c:\…` and
 * `C:\…` are different modules — mixing them makes *every* test file fail with:
 *
 *   Error: Vitest failed to find the runner.
 *   TypeError: Cannot read properties of undefined (reading 'config')
 *
 * `cmd.exe` (so `npm run` / `npm test`) hands over a lower-case drive, while
 * bash/`npx` and `import.meta.url` can disagree with each other, so the shim
 * makes every invocation agree. It is a no-op on macOS and Linux. Args are
 * forwarded untouched and the child's exit code is passed through so CI still
 * sees failures.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeDriveLetter } from './win-paths.mjs';

const repoRoot = normalizeDriveLetter(dirname(dirname(fileURLToPath(import.meta.url))));

const cwd = normalizeDriveLetter(process.cwd());
if (cwd !== process.cwd()) process.chdir(cwd);

const vitestEntry = normalizeDriveLetter(join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'));

const result = spawnSync(process.execPath, [vitestEntry, ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});

if (result.error) {
  console.error(`Failed to start vitest: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
