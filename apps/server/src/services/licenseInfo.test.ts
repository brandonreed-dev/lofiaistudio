import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { copyrightHolderFrom, findUp, LICENSE_FILE_ENV, locateLicenseFiles, readLicenseFacts } from './licenseInfo.js';

/**
 * Reading the build's own licence.
 *
 * Two things are pinned here and neither is obvious from the caller: the **holder is parsed
 * from the file** (restating it in code would let the panel attribute the work to somebody
 * the licence does not name), and **a missing file is `null`** — the monorepo layout means
 * the root is five directories up, and a packaged install may ship nothing at all.
 *
 * The last test is the real repository: if the `LICENSE` or the root manifest ever moves,
 * `GET /api/license` starts answering `null` and this is what says so first.
 */

let root: string;

/** Writes a file, creating parent directories as needed. */
function seed(relativePath: string, content: string): void {
  const full = join(root, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lofi-license-test-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * The packaged layout's one gap (E-6): `LICENSE` ships *beside* the server under
 * `resources/`, where the walk-up never meets it. The launcher points
 * `LOFIAISTUDIO_LICENSE_FILE` at the file instead — and these tests pin the three states
 * that variable can be in, because the wrong one is silent: a panel that attributes the
 * work to nobody, or to somebody else's build.
 */
describe('LOFIAISTUDIO_LICENSE_FILE', () => {
  it('reads the configured file instead of a walked-up one', () => {
    seed('packaged/LICENSE', '# Copyright @2026 Packaged Holder\n');
    seed('packaged/package.json', JSON.stringify({ name: 'packaged-product', version: '0.2.0', license: 'MIT' }));
    seed('walk-up/LICENSE', '# Copyright 2026 Repository Holder\n');
    seed('walk-up/package.json', JSON.stringify({ name: 'repository-product', version: '1.0.0' }));

    vi.stubEnv(LICENSE_FILE_ENV, join(root, 'packaged', 'LICENSE'));

    const facts = readLicenseFacts([join(root, 'walk-up')]);

    expect(facts.licensePath).toBe(join(root, 'packaged', 'LICENSE'));
    expect(facts.copyrightHolder).toBe('Packaged Holder');
    // The manifest comes from beside the configured file, never from the walked-up one.
    expect(facts.name).toBe('packaged-product');
    expect(facts.version).toBe('0.2.0');
  });

  it('does not walk up when the configured path is missing', () => {
    // A packaged build that lost its LICENSE must say so rather than report the
    // developer's monorepo copy, which describes a different version of the product.
    seed('lost/LICENSE', '# Copyright 2026 Repository Holder\n');
    seed('lost/package.json', JSON.stringify({ name: 'repository-product', version: '1.0.0' }));

    vi.stubEnv(LICENSE_FILE_ENV, join(root, 'absent', 'LICENSE'));

    const facts = readLicenseFacts([join(root, 'lost')]);

    expect(facts.licensePath).toBeNull();
    expect(facts.licenseText).toBeNull();
    expect(facts.copyrightHolder).toBeNull();
    expect(facts.version).toBeNull();
    // The facts that are true of the project regardless still come from PROJECT_INFO.
    expect(facts.spdx).toBe('MIT');
  });

  it('treats an empty value as "ship no licence"', () => {
    seed('off/LICENSE', '# Copyright 2026 Repository Holder\n');

    vi.stubEnv(LICENSE_FILE_ENV, '');

    expect(locateLicenseFiles([join(root, 'off')])).toEqual({ licensePath: null, manifestPath: null });
  });

  it('accepts a licence file with no manifest beside it', () => {
    seed('lone/LICENSE', '# Copyright 2026 Lone Holder\n');

    vi.stubEnv(LICENSE_FILE_ENV, join(root, 'lone', 'LICENSE'));

    expect(locateLicenseFiles([join(root, 'lone')])).toEqual({
      licensePath: join(root, 'lone', 'LICENSE'),
      manifestPath: null,
    });
  });
});

describe('copyrightHolderFrom', () => {
  it('reads the holder out of the file’s opening comment', () => {
    expect(copyrightHolderFrom('# Copyright @2026 Brandon Reed & LoFi AI Studio Contributors\n\nPermission…')).toBe(
      'Brandon Reed & LoFi AI Studio Contributors',
    );
  });

  it('handles the other spellings a licence file may use', () => {
    expect(copyrightHolderFrom('Copyright (c) 2024 Example Corp')).toBe('Example Corp');
    expect(copyrightHolderFrom('/* Copyright 2020 Acme */')).toBe('Acme');
    expect(copyrightHolderFrom('© 2019 Someone')).toBe('Someone');
  });

  it('has nothing to read when there is no text', () => {
    expect(copyrightHolderFrom(null)).toBeNull();
    expect(copyrightHolderFrom('\n\n   \n')).toBeNull();
  });

  it('does not invent a holder from a line that is only boilerplate', () => {
    expect(copyrightHolderFrom('# Copyright 2026')).toBeNull();
  });
});

describe('findUp', () => {
  it('finds a file several directories up', () => {
    seed('walk/LICENSE', 'text');
    expect(findUp('LICENSE', [join(root, 'walk', 'a', 'b', 'c')])).toBe(join(root, 'walk', 'LICENSE'));
  });

  it('answers null rather than walking the whole filesystem', () => {
    expect(findUp('nothing-here.txt', [join(root, 'walk')])).toBeNull();
  });
});

describe('readLicenseFacts', () => {
  it('reads a manifest and a LICENSE that sit together', () => {
    seed(
      'pair/package.json',
      JSON.stringify({ name: 'product', version: '9.9.9', license: 'Apache-2.0', homepage: 'https://example.test' }),
    );
    seed('pair/LICENSE', '# Copyright @2026 Pair Holder\n\nPermission is hereby granted…');

    const facts = readLicenseFacts([join(root, 'pair')]);

    expect(facts).toMatchObject({
      spdx: 'Apache-2.0',
      name: 'product',
      version: '9.9.9',
      copyrightHolder: 'Pair Holder',
      homepageUrl: 'https://example.test',
      licensePath: join(root, 'pair', 'LICENSE'),
    });
    expect(facts.licenseText).toContain('Permission is hereby granted');
  });

  it('takes the manifest beside the LICENSE, not the workspace one it walks past', () => {
    seed('mono/package.json', JSON.stringify({ name: 'the-product', version: '1.2.3', license: 'MIT' }));
    seed('mono/LICENSE', '# Copyright 2026 Mono Holder\n');
    seed('mono/apps/server/package.json', JSON.stringify({ name: '@example/server', version: '0.0.1' }));

    const facts = readLicenseFacts([join(root, 'mono', 'apps', 'server')]);

    expect(facts.name).toBe('the-product');
    expect(facts.version).toBe('1.2.3');
  });

  it('reports nulls — and still the licence — when nothing is on disk', () => {
    mkdirSync(join(root, 'empty'), { recursive: true });

    const facts = readLicenseFacts([join(root, 'empty')]);

    expect(facts).toMatchObject({
      spdx: 'MIT',
      version: null,
      copyrightHolder: null,
      licensePath: null,
      licenseText: null,
      homepageUrl: null,
    });
    expect(facts.repositoryUrl).toContain('github.com');
  });

  it('survives a manifest that is not valid JSON', () => {
    seed('broken/package.json', '{ not json');
    seed('broken/LICENSE', '# Copyright 2026 Broken Holder\n');

    const facts = readLicenseFacts([join(root, 'broken')]);

    expect(facts.version).toBeNull();
    expect(facts.copyrightHolder).toBe('Broken Holder');
    expect(facts.licensePath).toBe(join(root, 'broken', 'LICENSE'));
  });

  it('reads this repository’s own licence', () => {
    const facts = readLicenseFacts();

    expect(facts.spdx).toBe('MIT');
    expect(facts.licensePath).toMatch(/LICENSE$/);
    expect(facts.licenseText).toContain('Permission is hereby granted');
    expect(facts.copyrightHolder).toContain('Brandon Reed');
    expect(facts.version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
