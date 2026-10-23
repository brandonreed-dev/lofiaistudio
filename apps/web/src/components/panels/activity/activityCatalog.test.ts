import { describe, expect, it } from 'vitest';
import { ACTIVITY_STATUS_META, ACTIVITY_TYPE_META, MEDIA_TYPES, entityView, typeMeta } from './activityCatalog';

describe('typeMeta', () => {
  it('labels every type the server currently writes', () => {
    const emitted = [
      'runtime.text.completed',
      'runtime.image.completed',
      'runtime.video.completed',
      'runtime.audio.transcribed',
      'runtime.audio.synthesized',
      'runtime.3d.completed',
      'workflow.run.started',
      'workflow.run.completed',
      'workflow.run.failed',
      'workflow.imported',
      'workflow.version.restored',
      'webhook.triggered',
      'models.download.started',
      'models.download.deleted',
      'system.seeded',
      'runtime.ready',
      // Recorded runtime lifecycle transitions (`runtimeEventRecorder`).
      'runtime.started',
      'runtime.stopped',
      'runtime.crashed',
      'runtime.restarted',
      'runtime.online',
      'runtime.offline',
    ];
    for (const type of emitted) {
      expect(ACTIVITY_TYPE_META[type], type).toBeDefined();
      expect(typeMeta(type).label.length).toBeGreaterThan(0);
    }
  });

  it('falls back for an unknown type instead of hiding it', () => {
    expect(typeMeta('calendarEvents.created')).toMatchObject({ label: 'Calendar event created' });
    expect(typeMeta('brand.new.event').label).toBe('Brand new event');
    expect(typeMeta('brand.new.event').color).toBe('var(--text-2)');
  });
});

describe('entityView', () => {
  it('maps real entity types and type prefixes to panels', () => {
    expect(entityView('workflows', 'workflow.run.completed')?.view).toBe('workflows');
    expect(entityView(undefined, 'runtime.text.completed')?.view).toBe('servers');
    expect(entityView('calendarEvents')?.view).toBe('calendar');
    expect(entityView('nope', 'nothing.here')).toBeNull();
  });
});

describe('status and media metadata', () => {
  it('keeps unknown as its own outcome', () => {
    expect(ACTIVITY_STATUS_META.unknown.label).toBe('Unknown');
    expect(ACTIVITY_STATUS_META.success.color).toBe('var(--green)');
  });

  it('treats every generative event as media, and CRUD as not', () => {
    expect(MEDIA_TYPES.has('runtime.3d.completed')).toBe(true);
    expect(MEDIA_TYPES.has('runtime.audio.synthesized')).toBe(true);
    expect(MEDIA_TYPES.has('skills.created')).toBe(false);
  });
});
