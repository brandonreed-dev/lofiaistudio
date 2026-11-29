/**
 * Build the Capacitor shell's web bundle.
 *
 * One command, because the three things that can go wrong here are all silent:
 *
 * 1. **A launch token in the bundle.** `VITE_LOFI_TRANSPORT_TOKEN` is a per-launch secret
 *    for the browser the launcher opens; a shippable app must never carry one. The build
 *    refuses to start if it is set, rather than trusting the caller's environment.
 * 2. **Absolute asset URLs.** Capacitor serves the bundle from `capacitor://localhost`
 *    (iOS) or `https://localhost` (Android), so `/assets/...` resolves to the wrong place.
 *    The config sets `base: './'`; this script verifies the output.
 * 3. **A missing shell CSP.** The native document is never served by the Studio, so the
 *    server's strict CSP does not apply to it. `index.mobile.html` carries its own, and
 *    this script checks that it survived the build.
 *
 * The output is `apps/mobile/www`, which is what `npx cap copy`/`cap sync` reads.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const webDir = join(repoRoot, 'apps', 'web');
const outDir = join(repoRoot, 'apps', 'mobile', 'www');

if (process.env.VITE_LOFI_TRANSPORT_TOKEN?.trim()) {
  console.error('Refusing to build the mobile shell: VITE_LOFI_TRANSPORT_TOKEN is set.');
  console.error('That value is a per-launch secret; a shippable app must not carry one.');
  process.exit(1);
}

const vite = join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(vite)) {
  console.error(`Vite was not found at ${vite}. Run npm install first.`);
  process.exit(1);
}

const build = spawnSync(process.execPath, [vite, 'build', '--config', 'vite.mobile.config.ts'], {
  cwd: webDir,
  stdio: 'inherit',
});
if (build.error) {
  console.error(`Could not run Vite: ${build.error.message}`);
  process.exit(1);
}
if (build.status !== 0) process.exit(build.status ?? 1);

// Vite preserves the input HTML's name. Capacitor always loads `index.html`.
const source = join(outDir, 'index.mobile.html');
const target = join(outDir, 'index.html');
if (!existsSync(source)) {
  console.error(`The build completed without ${source}.`);
  process.exit(1);
}
renameSync(source, target);

const html = readFileSync(target, 'utf8');
const problems = [];
if (!html.includes('Content-Security-Policy')) problems.push('the shell CSP is missing');
if (!html.includes('connect-src') || !html.includes('ws:')) {
  problems.push('connect-src does not allow the Studio WebSocket');
}
if (/src="\/assets\/|href="\/assets\//.test(html)) {
  problems.push('asset URLs are absolute; Capacitor needs relative paths');
}
if (html.includes('/src/mobile/entry.tsx')) problems.push('the dev entry was not bundled');

if (problems.length > 0) {
  console.error('The mobile shell output is not shippable:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`Mobile shell built at ${target}`);
