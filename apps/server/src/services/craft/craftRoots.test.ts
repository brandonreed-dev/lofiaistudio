import { describe, expect, it } from 'vitest';
import { craftGrantProblem, craftGrantsProblem } from './craftRoots.js';

/**
 * The resolved half of a folder grant.
 *
 * `craftRootProblem` (shared) refuses a blank value, a `..` and a drive root. What it cannot do is
 * resolve a path, so the rule that matters most lives here: **a grant must not contain the Studio's
 * own data**. That is the difference between "PhotoCraft may read my renders" and "PhotoCraft may
 * read the SQLite store, the encryption key and `.env`" — an arbitrary file read by another name.
 */

const PROTECTED = ['/studio/data', '/studio/db'];

describe('craftGrantProblem', () => {
  it('accepts a folder that does not contain the Studio’s data', () => {
    expect(craftGrantProblem('/studio/outputs', PROTECTED)).toBeUndefined();
    expect(craftGrantProblem('/home/me/Pictures', PROTECTED)).toBeUndefined();
  });

  it('accepts a folder *inside* a protected one — narrower is still narrow', () => {
    // Pointing at one subfolder of the data root is a smaller grant than the root itself, and the
    // rule is about containment, not about a prefix match in the other direction.
    expect(craftGrantProblem('/studio/data/outputs', PROTECTED)).toBeUndefined();
  });

  it('refuses a folder that contains the data root, and says why', () => {
    const problem = craftGrantProblem('/studio', PROTECTED);
    expect(problem).toContain('encryption key');
  });

  it('refuses the data root itself', () => {
    expect(craftGrantProblem('/studio/data', PROTECTED)).toContain('encryption key');
  });

  it('is not fooled by a sibling with a shared prefix', () => {
    // `/studio/database-backup` is not inside `/studio/db`, and `/studio/db2` is not either.
    expect(craftGrantProblem('/studio/database-backup', PROTECTED)).toBeUndefined();
  });

  it('still applies the syntactic rules it does not own', () => {
    expect(craftGrantProblem('', PROTECTED)).toBe('Enter a folder.');
    expect(craftGrantProblem('/home/../etc', PROTECTED)).toContain('..');
    expect(craftGrantProblem('C:\\', PROTECTED)).toContain('drive root');
  });

  it('ignores an empty protected entry', () => {
    expect(craftGrantProblem('/studio/outputs', [''])).toBeUndefined();
  });
});

describe('craftGrantsProblem', () => {
  it('names the field the problem is in', () => {
    expect(craftGrantsProblem({ writeRoots: ['/studio'] }, PROTECTED)).toMatch(/^writeRoots:/);
    expect(craftGrantsProblem({ paths: ['/studio/db'] }, PROTECTED)).toMatch(/^paths:/);
  });

  it('passes when every grant is fine, and when there are none', () => {
    expect(craftGrantsProblem({ readRoots: ['/studio/out'], writeRoots: [], paths: [] }, PROTECTED)).toBeUndefined();
    expect(craftGrantsProblem({}, PROTECTED)).toBeUndefined();
  });
});
