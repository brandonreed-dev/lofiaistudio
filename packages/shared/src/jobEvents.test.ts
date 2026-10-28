import { describe, expect, it } from 'vitest';
import { IMPLEMENTED_JOB_EVENTS, isJobEventType, JOB_EVENTS, JOB_EVENT_TYPES, jobEventLabel } from './jobEvents.js';

/**
 * The event catalogue.
 *
 * Two properties matter beyond the shape: every id is unique (a duplicate would make the
 * picker's selection ambiguous), and `implemented` is a *claim about the codebase* the
 * panel acts on — it renders the implemented subset only, so a flag flipped without a
 * source behind it ships a trigger that can never fire.
 */

describe('JOB_EVENTS', () => {
  it('has a unique id per event', () => {
    expect(new Set(JOB_EVENT_TYPES).size).toBe(JOB_EVENT_TYPES.length);
  });

  it('labels every event', () => {
    for (const event of JOB_EVENTS) {
      expect(event.label.trim()).not.toBe('');
    }
  });

  it('derives the id list from the catalogue, in order', () => {
    expect(JOB_EVENT_TYPES).toEqual(JOB_EVENTS.map((event) => event.id));
  });

  it('offers only what a source emits', () => {
    expect(IMPLEMENTED_JOB_EVENTS).toEqual(JOB_EVENTS.filter((event) => event.implemented));
    // Flipping a flag is a claim that something emits the event, so each one lands in the same change
    // as its source — a flag without a source ships a trigger that can never fire.
    expect(IMPLEMENTED_JOB_EVENTS.map((event) => event.id)).toEqual([
      'workflow.run.failed',
      'workflow.run.completed',
      'agent.run.failed',
      'runtime.offline',
      'runtime.online',
      'webhook.received',
      'output.created',
      'task.assigned',
      'calendar.event.starting',
      'email.needs_reply',
    ]);
  });

  it('leaves nothing unoffered: every event in the catalogue has a source', () => {
    // `email.needs_reply` was the last one without a source. It is emitted from
    // `EmailAIService.classifyMessage` — the only writer of a classification — so the flag can be
    // true without a background model call behind it.
    expect(JOB_EVENTS.filter((event) => !event.implemented).map((event) => event.id)).toEqual([]);
  });
});

describe('isJobEventType', () => {
  it('accepts a catalogue id and rejects the rest', () => {
    expect(isJobEventType('workflow.run.failed')).toBe(true);
    expect(isJobEventType('email.needs_reply')).toBe(true);
    expect(isJobEventType('workflow.run.exploded')).toBe(false);
    expect(isJobEventType('')).toBe(false);
    expect(isJobEventType(undefined)).toBe(false);
    expect(isJobEventType(7)).toBe(false);
  });
});

describe('jobEventLabel', () => {
  it('returns the catalogue label', () => {
    expect(jobEventLabel('runtime.offline')).toBe('A runtime goes offline');
  });

  it('falls back to the id, so a row never reads undefined', () => {
    expect(jobEventLabel('nope' as never)).toBe('nope');
  });
});
