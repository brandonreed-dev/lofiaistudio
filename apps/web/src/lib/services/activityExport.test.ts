import { describe, expect, it, vi } from 'vitest';
import type { ActivityEvent } from '@lofiaistudio/shared';

const { downloadBlob } = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('./downloadFile', () => ({ downloadBlob }));

const { downloadActivity, serializeActivityCsv, serializeActivityJson } = await import('./activityExport');

const EVENT: ActivityEvent = {
  id: 'e1',
  type: 'runtime.text.completed',
  title: 'Text, "quoted"',
  message: 'First line\nsecond line',
  tone: 'green',
  status: 'success',
  durationMs: 840,
  modelId: 'gemma4:e4b',
  runtime: 'ollama',
  tokens: { prompt: 10, completion: 20, total: 30 },
  entityType: 'runtime',
  entityId: 'ollama',
  createdAt: '2026-03-10T14:00:00.000Z',
  cost: { amount: 0.5, currency: 'USD' },
};

describe('serializeActivityCsv', () => {
  it('quotes commas, quotes and newlines so the row count stays honest', () => {
    const csv = serializeActivityCsv([EVENT]);
    expect(csv.split('\n')[0]).toContain('status');
    expect(csv).toContain('"Text, ""quoted"""');
    expect(csv).toContain('"First line\nsecond line"');
    expect(csv).toContain('840');
    expect(csv).toContain('gemma4:e4b');
  });

  it('leaves a missing measurement empty rather than writing zero', () => {
    const csv = serializeActivityCsv([
      { ...EVENT, message: 'plain message', durationMs: undefined, tokens: undefined, status: undefined },
    ]);
    const row = csv.split('\n')[1]!;
    // status → '' before the tone; duration/tokens/trigger/error stay empty.
    expect(row).toContain('plain message,,green');
    expect(row).toContain('gemma4:e4b,ollama,,,,,,,0.5,USD');
    expect(row).not.toContain(',0,');
  });
});

describe('serializeActivityJson', () => {
  it('round-trips the event', () => {
    expect(JSON.parse(serializeActivityJson([EVENT]))).toEqual([EVENT]);
  });
});

describe('downloadActivity', () => {
  it('downloads the given rows with the right mime type', () => {
    downloadActivity([EVENT], 'json');
    expect(downloadBlob).toHaveBeenCalledWith(
      expect.any(String),
      'application/json',
      expect.stringMatching(/^activity-export-.*\.json$/),
    );
  });
});
