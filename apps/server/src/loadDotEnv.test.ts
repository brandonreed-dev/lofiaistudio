import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadDotEnv, parseDotEnv } from './loadDotEnv.js';

/**
 * The `.env` loader.
 *
 * It exists because `.env.example` told operators to create a `.env` and nothing read it — so a flag
 * set there did nothing at all. These tests pin the two halves that make it safe: the parser's rules,
 * and the precedence (a real environment variable always wins, and a test run ignores the file).
 */

/** Keys the fixtures touch, removed after each test so the suite cannot leak into another. */
const MANAGED = ['LOFIAISTUDIO_CRAFT', 'A_QUOTED', 'A_BARE', 'AN_EXPORTED', 'A_COMMENTED', 'NOT_A_KEY'];

beforeAll(() => {
  for (const key of MANAGED) delete process.env[key];
});

afterEach(() => {
  for (const key of MANAGED) delete process.env[key];
});

describe('parseDotEnv', () => {
  it('reads plain pairs, and ignores blanks and comments', () => {
    const pairs = parseDotEnv(['# a comment', '', 'LOFIAISTUDIO_CRAFT=1', '   ', 'A_BARE=plain'].join('\n'));

    expect(pairs).toEqual([
      ['LOFIAISTUDIO_CRAFT', '1'],
      ['A_BARE', 'plain'],
    ]);
  });

  it('strips quotes and an `export ` prefix', () => {
    const pairs = parseDotEnv(['A_QUOTED="a value"', "AN_EXPORTED='exported'", 'export A_BARE=bare'].join('\n'));

    expect(pairs).toEqual([
      ['A_QUOTED', 'a value'],
      ['AN_EXPORTED', 'exported'],
      ['A_BARE', 'bare'],
    ]);
  });

  it('ends an unquoted value at a trailing comment, and keeps one inside quotes', () => {
    const pairs = parseDotEnv(['A_BARE=value # not part of it', 'A_QUOTED="value # kept"'].join('\n'));

    expect(pairs).toEqual([
      ['A_BARE', 'value'],
      ['A_QUOTED', 'value # kept'],
    ]);
  });

  it('keeps an empty value, because `KEY=` is how an operator clears a setting', () => {
    expect(parseDotEnv('LOFIAISTUDIO_CRAFT=')).toEqual([['LOFIAISTUDIO_CRAFT', '']]);
  });

  it('skips a line it does not understand rather than guessing', () => {
    const pairs = parseDotEnv(['NOT A PAIR', '=orphan', '2BAD=x', 'A_BARE=ok'].join('\n'));

    expect(pairs).toEqual([['A_BARE', 'ok']]);
  });

  it('handles CRLF, which is what a Windows editor writes', () => {
    expect(parseDotEnv('A_BARE=one\r\nLOFIAISTUDIO_CRAFT=1\r\n')).toEqual([
      ['A_BARE', 'one'],
      ['LOFIAISTUDIO_CRAFT', '1'],
    ]);
  });
});

describe('loadDotEnv', () => {
  /** A temporary directory holding one `.env` file. */
  function envDir(body: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'lofi-dotenv-'));
    writeFileSync(join(dir, '.env'), body);
    return dir;
  }

  it('applies the file, so a flag set there reaches the server', () => {
    const dir = envDir('LOFIAISTUDIO_CRAFT=1\n');

    const used = loadDotEnv({ cwd: dir, repoRoot: dir, testRun: false });

    expect(used).toBe(join(dir, '.env'));
    expect(process.env['LOFIAISTUDIO_CRAFT']).toBe('1');
  });

  it('falls back to the repository root, which is where a developer keeps it', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'lofi-dotenv-cwd-'));
    const root = envDir('LOFIAISTUDIO_CRAFT=1\n');

    const used = loadDotEnv({ cwd, repoRoot: root, testRun: false });

    // `npm start -w @lofiaistudio/server` runs from the package; the root file is still the one meant.
    expect(used).toBe(join(root, '.env'));
    expect(process.env['LOFIAISTUDIO_CRAFT']).toBe('1');
  });

  it('never overrides a real environment variable', () => {
    process.env['LOFIAISTUDIO_CRAFT'] = '0';
    const dir = envDir('LOFIAISTUDIO_CRAFT=1\n');

    loadDotEnv({ cwd: dir, repoRoot: dir, testRun: false });

    // `FOO=0 npm start` beats the file, which is the precedence a shell user expects.
    expect(process.env['LOFIAISTUDIO_CRAFT']).toBe('0');
  });

  it('is a no-op when there is no file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lofi-dotenv-empty-'));

    expect(loadDotEnv({ cwd: dir, repoRoot: dir, testRun: false })).toBeUndefined();
    expect(process.env['LOFIAISTUDIO_CRAFT']).toBeUndefined();
  });

  it('does nothing at all under the test runner', () => {
    const dir = envDir('LOFIAISTUDIO_CRAFT=1\n');

    expect(loadDotEnv({ cwd: dir, repoRoot: dir, testRun: true })).toBeUndefined();
    // The guard the suites depend on: a developer's `.env` must not reach a test run.
    expect(process.env['LOFIAISTUDIO_CRAFT']).toBeUndefined();
  });
});

afterAll(() => {
  for (const key of MANAGED) delete process.env[key];
});
