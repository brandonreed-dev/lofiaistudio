#!/usr/bin/env node
/**
 * Bump the Android store version.
 *
 * The Android version is independent of the repo's package version: a store upload needs a
 * monotonically increasing `versionCode` and a human `versionName`, and only the native
 * project cares. `apps/mobile/android/version.properties` is the source the Gradle build
 * reads, so this is the one edit a release needs.
 *
 * Usage: npm run mobile:version -- 0.2.1 2
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const [version, code] = process.argv.slice(2);

if (!version || !/^\d+\.\d+\.\d+$/.test(version) || !code || !/^\d+$/.test(code) || Number(code) < 1) {
  console.error('Usage: npm run mobile:version -- <major.minor.patch> <versionCode>');
  console.error('The versionCode must be a positive integer greater than the last store upload.');
  process.exit(1);
}

const target = join(repoRoot, 'apps', 'mobile', 'android', 'version.properties');
writeFileSync(target, `versionCode=${code}\nversionName=${version}\n`);
console.log(`Android version set to ${version} (versionCode ${code}).`);
