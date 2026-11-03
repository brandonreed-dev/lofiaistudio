import { describe, expect, it } from 'vitest';
import { mintToken } from './token';

describe('mintToken', () => {
  it('returns a 43-character base64url string', () => {
    expect(mintToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('is unique per call', () => {
    expect(mintToken()).not.toBe(mintToken());
  });
});
