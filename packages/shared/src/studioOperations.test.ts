import { describe, expect, it } from 'vitest';
import {
  isStudioOperation,
  STUDIO_OPERATION_ORDER,
  STUDIO_OPERATIONS,
  studioOperationLabel,
  studioOperationRequirement,
  studioOperationWrites,
  type StudioOperation,
} from './studioOperations.js';

/**
 * The studio-operation table.
 *
 * This suite pins the *table*, not a handler: what an operation claims to need, and which ones
 * write. Both are load-bearing — the panel refuses a Test run from the requirement, and the
 * editor shows a confirmation from `writes` — so a new operation has to be considered here
 * rather than only in the executor.
 */

const OPERATIONS = Object.keys(STUDIO_OPERATIONS) as StudioOperation[];

describe('STUDIO_OPERATIONS', () => {
  it('describes every operation', () => {
    for (const operation of OPERATIONS) {
      const meta = STUDIO_OPERATIONS[operation];
      expect(meta.label.trim(), operation).not.toBe('');
      expect(meta.summary.trim(), operation).not.toBe('');
      expect(typeof meta.writes, operation).toBe('boolean');
    }
  });

  it('names an operation in the same shape a skill is named', () => {
    // `category.action` — the convention `SKILL_NAME_HINT` states, which is why a seeded
    // skill can be called exactly what it runs.
    for (const operation of OPERATIONS) {
      expect(operation, operation).toMatch(/^[a-z0-9]+(\.[a-z0-9_]+)+$/);
    }
  });

  it('only requires a modality the model layer really has', () => {
    const modalities = ['text', 'image', 'audio', 'video', '3d'];
    for (const operation of OPERATIONS) {
      const required = STUDIO_OPERATIONS[operation].requiresModel;
      if (required) expect(modalities, operation).toContain(required);
    }
  });

  it('pins exactly which operations write', () => {
    // A write is shown behind a confirmation and marked 🔒 in the seeded defaults, so this list
    // growing is a product decision rather than a side effect.
    expect(OPERATIONS.filter((operation) => STUDIO_OPERATIONS[operation].writes).sort()).toEqual([
      'board.create_task',
      'board.update_task',
      'calendar.create_event',
      'channel.post_message',
      'knowledge.index_folder',
      'studio.run_workflow',
    ]);
  });

  it('lists the operations in table order, so a picker cannot reorder itself', () => {
    expect(STUDIO_OPERATION_ORDER).toEqual(OPERATIONS);
  });
});

describe('isStudioOperation', () => {
  it('accepts every row and refuses anything else', () => {
    for (const operation of OPERATIONS) expect(isStudioOperation(operation)).toBe(true);
    expect(isStudioOperation('text.summarise')).toBe(false);
    expect(isStudioOperation(undefined)).toBe(false);
    expect(isStudioOperation(42)).toBe(false);
    // `in` would accept this; `Object.hasOwn` does not.
    expect(isStudioOperation('constructor')).toBe(false);
  });
});

describe('studioOperationLabel', () => {
  it('uses the table for a known operation', () => {
    expect(studioOperationLabel('text.complete')).toBe('Text completion');
  });

  it('keeps a stored value it does not know, rather than pretending it is absent', () => {
    // A row written by a newer build should read as that operation, not as `—`.
    expect(studioOperationLabel('image.upscale')).toBe('image.upscale');
  });

  it('reads an absent operation as a dash', () => {
    expect(studioOperationLabel(undefined)).toBe('—');
    expect(studioOperationLabel('')).toBe('—');
  });
});

describe('studioOperationRequirement', () => {
  it('names a model requirement', () => {
    expect(studioOperationRequirement('text.complete')).toBe('a text model');
  });

  it('names a connection requirement', () => {
    expect(studioOperationRequirement('channel.post_message')).toBe('a connected chat channel');
    expect(studioOperationRequirement('knowledge.search')).toBe('a connected vector collection');
    expect(studioOperationRequirement('inbox.recent')).toBe('a connected mail account');
  });

  it('is empty when nothing is required', () => {
    expect(studioOperationRequirement('calendar.list')).toBe('');
    expect(studioOperationRequirement('studio.runtime_status')).toBe('');
  });
});

describe('studioOperationWrites', () => {
  it('answers from the table', () => {
    expect(studioOperationWrites('knowledge.index_folder')).toBe(true);
    expect(studioOperationWrites('calendar.list')).toBe(false);
  });

  it('treats an absent or unknown operation as a read', () => {
    // The conservative answer for a confirmation gate: an unknown row does not claim to write.
    expect(studioOperationWrites(undefined)).toBe(false);
    expect(studioOperationWrites('text.future' as StudioOperation)).toBe(false);
  });
});
