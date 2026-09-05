import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { relativeTime, formatBytes } from './feedback';

describe('relativeTime', () => {
  const RealDate = Date;

  beforeEach(() => {
    const fixedNow = new Date('2024-01-15T12:00:00Z').getTime();
    global.Date = class extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) return new RealDate(fixedNow);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return new (RealDate as any)(...args);
      }
      static now() {
        return fixedNow;
      }
    } as typeof Date;
  });

  afterEach(() => {
    global.Date = RealDate;
  });

  it('returns "now" for a near-future timestamp', () => {
    const ts = new Date(Date.now() + 10_000).toISOString();
    expect(relativeTime(ts)).toBe('now');
  });

  it('returns "just now" for a recent past timestamp', () => {
    const ts = new Date(Date.now() - 10_000).toISOString();
    expect(relativeTime(ts)).toBe('just now');
  });

  it('returns minutes ago', () => {
    const ts = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(relativeTime(ts)).toBe('5m ago');
  });

  it('returns minutes from now', () => {
    const ts = new Date(Date.now() + 10 * 60_000).toISOString();
    expect(relativeTime(ts)).toBe('10m from now');
  });

  it('returns hours ago', () => {
    const ts = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    expect(relativeTime(ts)).toBe('3h ago');
  });

  it('returns hours from now', () => {
    const ts = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
    expect(relativeTime(ts)).toBe('3h from now');
  });

  it('falls back to locale date for >24h', () => {
    const ts = new Date(Date.now() - 2 * 24 * 60 * 60_000 + 1_000).toISOString();
    const result = relativeTime(ts);
    expect(typeof result).toBe('string');
    expect(result).not.toContain('ago');
    expect(result).not.toContain('from now');
  });
});

describe('formatBytes', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('formats kilobytes', () => {
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('2 KB');
  });

  it('formats megabytes', () => {
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });

  it('formats gigabytes', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.5 GB');
  });

  it('formats terabytes', () => {
    expect(formatBytes(1024 * 1024 * 1024 * 1024)).toBe('1.0 TB');
  });

  it('uses zero decimals for whole numbers >= 100', () => {
    expect(formatBytes(100 * 1024)).toBe('100 KB');
    expect(formatBytes(1500 * 1024 * 1024)).toBe('1.5 GB');
  });
});
