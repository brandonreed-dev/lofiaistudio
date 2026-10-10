import { describe, expect, it } from 'vitest';
import type { SavedAudioConfig } from '@/stores/audioStore';
import { audioTemplatesForMode, describeAudioTemplate } from './templateSummary';

/**
 * The audio panel offers a Templates dropdown that is scoped to the active
 * direction (STT templates in STT mode, TTS templates in TTS mode) and shows a
 * one-line summary of each template's settings.
 */
const config = (overrides: Partial<SavedAudioConfig>): SavedAudioConfig => ({
  id: 'cfg',
  name: 'Template',
  mode: 'stt',
  params: {},
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('audioTemplatesForMode', () => {
  const configs = [
    config({ id: 'a', mode: 'stt' }),
    config({ id: 'b', mode: 'tts' }),
    config({ id: 'c', mode: 'stt' }),
  ];

  it('keeps only the templates for the requested direction', () => {
    expect(audioTemplatesForMode(configs, 'stt').map((c) => c.id)).toEqual(['a', 'c']);
    expect(audioTemplatesForMode(configs, 'tts').map((c) => c.id)).toEqual(['b']);
  });

  it('returns nothing when there are no templates for the direction', () => {
    expect(audioTemplatesForMode([config({ mode: 'tts' })], 'stt')).toEqual([]);
  });
});

describe('describeAudioTemplate', () => {
  it('summarises an STT template with an explicit language', () => {
    expect(describeAudioTemplate(config({ mode: 'stt', params: { language: 'en' } }))).toBe(
      'Speech to Text · language en',
    );
  });

  it('shows auto language and translate for a default STT template', () => {
    expect(describeAudioTemplate(config({ mode: 'stt', params: { translate: true } }))).toBe(
      'Speech to Text · auto language · translate',
    );
  });

  it('summarises a TTS template', () => {
    expect(describeAudioTemplate(config({ mode: 'tts', params: { speed: 1.5, outputFormat: 'wav' } }))).toBe(
      'Text to Speech · speed 1.5x · WAV',
    );
  });
});
