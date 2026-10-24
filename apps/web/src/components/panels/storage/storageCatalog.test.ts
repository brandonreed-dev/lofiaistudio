import { describe, expect, it } from 'vitest';
import { RUNTIME_SERVICES } from '@lofiaistudio/shared';
import {
  HANDOFF_FOR_CATEGORY,
  KPI_TONE_COLOUR,
  SOURCE_SERVICE,
  STORAGE_CATEGORY_META,
  STORAGE_CATEGORY_ORDER,
  STORAGE_SORT_OPTIONS,
} from './storageCatalog';

/**
 * The panel's tables.
 *
 * These are the values a card, a pill and the menu all read, so a table that drifted
 * from the server's vocabulary would render a control that cannot act — which is why
 * the assertions are about *coverage* rather than about the labels.
 */

describe('the category pills', () => {
  it('covers "all" plus every category the server classifier can return, exactly once', () => {
    // The seven categories `FileCategory` declares, plus the "all" pseudo-entry.
    const expected = ['all', 'image', 'video', 'audio', 'model3d', 'json', 'text', 'other'];
    expect([...STORAGE_CATEGORY_ORDER].sort()).toEqual([...expected].sort());
    expect(new Set(STORAGE_CATEGORY_ORDER).size).toBe(STORAGE_CATEGORY_ORDER.length);
  });

  it('has metadata for every pill', () => {
    for (const entry of STORAGE_CATEGORY_ORDER) {
      expect(STORAGE_CATEGORY_META[entry].label.length).toBeGreaterThan(0);
      expect(STORAGE_CATEGORY_META[entry].short.length).toBeGreaterThan(0);
    }
  });
});

describe('the source → service table', () => {
  it('names exactly the sources the server exposes', () => {
    expect(Object.keys(SOURCE_SERVICE).sort()).toEqual(['comfyui', 'lofiaistudio', 'unsloth']);
  });

  it('maps only to real runtime services', () => {
    for (const service of Object.values(SOURCE_SERVICE)) {
      if (service === null) continue;
      expect(RUNTIME_SERVICES[service]).toBeDefined();
    }
  });

  it('leaves Studio\u2019s own outputs unattributed, because no external service writes them', () => {
    expect(SOURCE_SERVICE.lofiaistudio).toBeNull();
    expect(SOURCE_SERVICE.comfyui).toBe('comfyui');
    expect(SOURCE_SERVICE.unsloth).toBe('unsloth');
  });
});

describe('the handoff table', () => {
  it('maps only the three categories that have a router-state contract', () => {
    expect(Object.keys(HANDOFF_FOR_CATEGORY).sort()).toEqual(['image', 'model3d', 'video']);
    expect(HANDOFF_FOR_CATEGORY.audio).toBeUndefined();
    expect(HANDOFF_FOR_CATEGORY.json).toBeUndefined();
  });
});

describe('the sort options', () => {
  it('offers each of the four orders once', () => {
    expect(STORAGE_SORT_OPTIONS.map((option) => option.value)).toEqual([
      'date-desc',
      'date-asc',
      'name-asc',
      'size-desc',
    ]);
  });
});

describe('the KPI tones', () => {
  it('resolves every tone to a theme token', () => {
    for (const tone of ['accent', 'green', 'blue', 'amber', 'muted']) {
      expect(KPI_TONE_COLOUR[tone]).toMatch(/^var\(--/);
    }
  });
});
