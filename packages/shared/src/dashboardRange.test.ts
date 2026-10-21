import { describe, expect, it } from 'vitest';
import { dashboardBucketIndex, dashboardPreviousBucketIndex, dashboardWindow } from './dashboardRange.js';

/**
 * Pinned clock and a UTC offset of 0, so the assertions are about the range
 * maths rather than the machine the suite runs on.
 */
const NOW = new Date('2026-03-10T15:30:00.000Z');
const UTC = 0;

describe('dashboardWindow', () => {
  it('buckets Today by local hour and compares against yesterday’s same span', () => {
    const window = dashboardWindow('today', NOW, UTC);

    expect(window.bucket).toBe('hour');
    expect(window.from).toBe('2026-03-10T00:00:00.000Z');
    expect(window.to).toBe(NOW.toISOString());
    expect(window.previousFrom).toBe('2026-03-09T00:00:00.000Z');
    // 15:30 elapsed yesterday, not a full day.
    expect(window.previousTo).toBe('2026-03-09T15:30:00.000Z');
    expect(window.bucketStarts).toHaveLength(24);
    expect(window.labels).toHaveLength(24);
    expect(window.labels[0]).toBe('12a');
    expect(window.labels[12]).toBe('12p');
    expect(window.labels[13]).toBe('1p');
    expect(window.labels[23]).toBe('11p');
  });

  it('makes a 7-day window of seven daily buckets ending today', () => {
    const window = dashboardWindow('7d', NOW, UTC);

    expect(window.bucket).toBe('day');
    expect(window.from).toBe('2026-03-04T00:00:00.000Z');
    expect(window.previousFrom).toBe('2026-02-25T00:00:00.000Z');
    expect(window.previousTo).toBe('2026-03-04T00:00:00.000Z');
    expect(window.bucketStarts).toHaveLength(7);
    expect(window.labels[0]).toBe('Wed');
    expect(window.labels[6]).toBe('Tue');
  });

  it('makes a 30-day window of thirty daily buckets', () => {
    const window = dashboardWindow('30d', NOW, UTC);

    expect(window.from).toBe('2026-02-09T00:00:00.000Z');
    expect(window.bucketStarts).toHaveLength(30);
    expect(window.labels[0]).toBe('2/9');
    expect(window.labels[29]).toBe('3/10');
  });

  it('groups 90 days into thirty three-day buckets', () => {
    const window = dashboardWindow('90d', NOW, UTC);

    expect(window.bucket).toBe('3day');
    expect(window.from).toBe('2025-12-11T00:00:00.000Z');
    expect(window.previousFrom).toBe('2025-09-12T00:00:00.000Z');
    expect(window.previousTo).toBe(window.from);
    expect(window.bucketStarts).toHaveLength(30);
    expect(window.bucketStarts[29]).toBe('2026-03-08T00:00:00.000Z');
  });

  it('shifts local day boundaries by the supplied offset', () => {
    // UTC-5: local midnight on the 10th is 05:00Z.
    const window = dashboardWindow('today', NOW, 300);

    expect(window.from).toBe('2026-03-10T05:00:00.000Z');
    expect(dashboardBucketIndex('2026-03-10T05:00:00.000Z', window, 300)).toBe(0);
    expect(dashboardBucketIndex('2026-03-10T04:59:00.000Z', window, 300)).toBeNull();
  });
});

describe('bucket indices', () => {
  const window = dashboardWindow('7d', NOW, UTC);

  it('maps an instant to its local day', () => {
    expect(dashboardBucketIndex('2026-03-04T05:00:00.000Z', window, UTC)).toBe(0);
    expect(dashboardBucketIndex('2026-03-10T14:00:00.000Z', window, UTC)).toBe(6);
  });

  it('rejects instants outside the current window', () => {
    expect(dashboardBucketIndex('2026-03-03T23:59:00.000Z', window, UTC)).toBeNull();
    expect(dashboardBucketIndex('2026-03-10T15:31:00.000Z', window, UTC)).toBeNull();
  });

  it('maps the previous window independently of the current labels', () => {
    expect(dashboardPreviousBucketIndex('2026-03-03T10:00:00.000Z', window, UTC)).toBe(6);
    expect(dashboardPreviousBucketIndex('2026-02-25T00:00:00.000Z', window, UTC)).toBe(0);
  });

  it('groups three-day buckets by local day', () => {
    const ninety = dashboardWindow('90d', NOW, UTC);

    expect(dashboardBucketIndex('2025-12-11T12:00:00.000Z', ninety, UTC)).toBe(0);
    expect(dashboardBucketIndex('2025-12-13T23:00:00.000Z', ninety, UTC)).toBe(0);
    expect(dashboardBucketIndex('2025-12-14T00:00:00.000Z', ninety, UTC)).toBe(1);
  });
});
