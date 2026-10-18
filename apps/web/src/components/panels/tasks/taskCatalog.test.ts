import { describe, expect, it } from 'vitest';
import { TASK_PRIORITIES, TASK_STATUSES } from '@lofiaistudio/shared';
import {
  TASK_COLUMNS,
  TASK_INTEGRATIONS,
  TASK_LABEL_NAMES,
  TASK_LABELS,
  TASK_PRIORITIES_TABLE,
  userPaletteColor,
} from './taskCatalog';

/**
 * The board's presentation tables.
 *
 * The point of these tests is **drift**: the columns and priorities are rendered from
 * this file but validated by the server against the shared unions, so a status the
 * board draws and the server rejects (or the reverse) is a card that disappears. Order
 * matters too — it is the left-to-right order of the board.
 */
describe('taskCatalog', () => {
  it('draws exactly the columns the server accepts, in the shared order', () => {
    expect(TASK_COLUMNS.map((column) => column.id)).toEqual([...TASK_STATUSES]);
  });

  it('offers exactly the priorities the server accepts, in the shared order', () => {
    expect(TASK_PRIORITIES_TABLE.map((priority) => priority.id)).toEqual([...TASK_PRIORITIES]);
  });

  it('gives every column, priority and label a label and a colour', () => {
    for (const column of TASK_COLUMNS) {
      expect(column.label.length).toBeGreaterThan(0);
      expect(column.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const priority of TASK_PRIORITIES_TABLE) {
      expect(priority.label.length).toBeGreaterThan(0);
      expect(priority.mark.length).toBeGreaterThan(0);
      expect(priority.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(TASK_LABEL_NAMES.length).toBeGreaterThan(0);
    for (const name of TASK_LABEL_NAMES) {
      expect(TASK_LABELS[name]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('keeps the label names unique', () => {
    expect(new Set(TASK_LABEL_NAMES).size).toBe(TASK_LABEL_NAMES.length);
  });

  it('lists the trackers the integrations dialog offers, each with a glyph', () => {
    expect(TASK_INTEGRATIONS.length).toBeGreaterThan(0);
    for (const integration of TASK_INTEGRATIONS) {
      expect(integration.name.length).toBeGreaterThan(0);
      expect(integration.glyph.length).toBe(1);
      expect(integration.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('gives a person the same colour every time, and spreads ids across the palette', () => {
    // Stable: the same id must not change colour between renders or sessions.
    expect(userPaletteColor('user-1')).toBe(userPaletteColor('user-1'));
    const colours = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(userPaletteColor));
    expect(colours.size).toBeGreaterThan(1);
  });
});
