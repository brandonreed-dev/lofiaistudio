import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUNDLE_DIR_ENV,
  BUNDLE_MARKER,
  bundleDir,
  bundleMarkerPath,
  bundleSubdir,
  isBundleDisabled,
} from './bundleDir.js';

/**
 * Where the shipped default content is resolved from.
 *
 * Four answers, and the distinction between an **absent** env var and an **empty** one is the
 * load-bearing part: the test runner sets it to `''` to load nothing, so `!value` would silently
 * turn the suite's explicit "off" into "find the repository's bundle".
 */

const tempDirs: string[] = [];
const original = process.env[BUNDLE_DIR_ENV];

/** A temporary directory, with or without the marker file. */
function bundleFixture(withMarker: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'lofiai-bundle-'));
  tempDirs.push(dir);
  if (withMarker) writeFileSync(join(dir, BUNDLE_MARKER), JSON.stringify({ name: 'test bundle', version: 1 }));
  return dir;
}

afterEach(() => {
  if (original === undefined) delete process.env[BUNDLE_DIR_ENV];
  else process.env[BUNDLE_DIR_ENV] = original;

  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('bundleDir', () => {
  it('uses the directory the environment names', () => {
    const dir = bundleFixture(true);
    process.env[BUNDLE_DIR_ENV] = dir;

    expect(bundleDir()).toBe(dir);
    expect(bundleMarkerPath()).toBe(join(dir, BUNDLE_MARKER));
    expect(bundleSubdir('skills')).toBe(join(dir, 'skills'));
  });

  it('refuses a directory with no marker file, rather than treating it as a bundle', () => {
    // Pointing at the wrong directory is a misconfiguration; loading nothing from it is safer than
    // loading whatever happens to be there.
    const dir = bundleFixture(false);
    process.env[BUNDLE_DIR_ENV] = dir;

    expect(bundleDir()).toBeNull();
    expect(bundleSubdir('skills')).toBeNull();
  });

  it('treats an empty value as "no bundle", even when the repository ships one', () => {
    // This is the flag the test runner sets. `!value` would have fallen through to discovery here,
    // which is exactly the bug this test exists for.
    process.env[BUNDLE_DIR_ENV] = '';

    expect(isBundleDisabled()).toBe(true);
    expect(bundleDir()).toBeNull();
  });

  it('finds the bundle this repository ships when nothing is configured', () => {
    // Pins the layout: the marker is `defaults/bundle.json` at the repository root, found by walking
    // up from the module (or the process directory), so dev and a built `dist/` both resolve it.
    delete process.env[BUNDLE_DIR_ENV];

    const dir = bundleDir();
    expect(dir).not.toBeNull();
    expect(dir?.endsWith('defaults')).toBe(true);
    expect(existsSync(join(dir!, BUNDLE_MARKER))).toBe(true);
  });

  it('is not "disabled" when the variable is simply absent', () => {
    delete process.env[BUNDLE_DIR_ENV];
    expect(isBundleDisabled()).toBe(false);
  });

  it('ignores a blank value, which is not the same as an empty one', () => {
    // `''` means "off"; `'   '` is a typo, and reading it as a path would be a mystery to debug.
    process.env[BUNDLE_DIR_ENV] = '   ';
    expect(isBundleDisabled()).toBe(false);
    expect(bundleDir()).toBeNull();
  });

  it('has no marker path and no sub-directories when there is no bundle', () => {
    process.env[BUNDLE_DIR_ENV] = '';

    expect(bundleMarkerPath()).toBeNull();
    expect(bundleSubdir('skills')).toBeNull();
  });
});
