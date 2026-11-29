import { describe, expect, it } from 'vitest';
import type { AudioModel } from '@lofiaistudio/shared';
import { resolveSelection, voiceForModel } from './useAudioModels';

/**
 * Selection/mismatch rules behind the audio panel's model dropdowns.
 *
 * A provider and its model are separate selections, and the server resolves the
 * model *against the requested runtime* — a mismatch surfaces as
 * `Audio TTS model not found: qwen3-tts` even though the download was fine.
 */
const model = (id: string, runtime: string): AudioModel => ({
  id,
  name: id,
  modality: 'audio',
  type: 'tts',
  status: 'unloaded',
  runtime: runtime as AudioModel['runtime'],
});

const ttsModels = [model('mms-tts-eng', 'transformers'), model('qwen3-tts', 'qwen3-tts')];

describe('resolveSelection', () => {
  it('keeps a selection that the chosen provider owns', () => {
    expect(resolveSelection(ttsModels, 'transformers', 'mms-tts-eng')).toBe('mms-tts-eng');
  });

  it('replaces a model left over from another runtime when a provider is picked', () => {
    // The reported bug: Qwen3 TTS stayed selected after switching to the
    // built-in engine, so the request named qwen3-tts on the transformers
    // runtime and came back as "model not found".
    expect(resolveSelection(ttsModels, 'transformers', 'qwen3-tts')).toBe('mms-tts-eng');
  });

  it('picks the provider’s first model when nothing is selected yet', () => {
    expect(resolveSelection(ttsModels, 'transformers', null)).toBe('mms-tts-eng');
    expect(resolveSelection(ttsModels, 'qwen3-tts', null)).toBe('qwen3-tts');
  });

  it('clears the selection while the provider has no model of that kind', () => {
    // The Parameters panel then shows the "download a model" hint and the run
    // button stays disabled instead of firing a doomed request.
    expect(resolveSelection([model('mms-tts-eng', 'transformers')], 'qwen3-tts', null)).toBeNull();
  });

  it('keeps a valid selection and adopts the first model when none is selected', () => {
    expect(resolveSelection(ttsModels, null, 'qwen3-tts')).toBe('qwen3-tts');
    expect(resolveSelection(ttsModels, null, null)).toBe('mms-tts-eng');
  });

  it('adopts a newly downloaded model once the refreshed list contains one', () => {
    // The catalog refetch after a download is what makes this work: no selection
    // on the built-in engine, then the model appears.
    expect(resolveSelection(ttsModels, 'transformers', null)).toBe('mms-tts-eng');
  });

  it('drops a selection whose model no longer exists', () => {
    expect(resolveSelection([model('other', 'transformers')], null, 'deleted-model')).toBe('other');
    expect(resolveSelection([], null, 'deleted-model')).toBeNull();
  });
});

describe('voiceForModel', () => {
  const withVoices = (voices?: string[]): AudioModel => ({
    ...model('tts-model', 'transformers'),
    ...(voices ? { voices } : {}),
  });

  it('passes a voice the model advertises', () => {
    expect(voiceForModel(withVoices(['af_bella', 'am_adam']), 'am_adam')).toBe('am_adam');
  });

  it('repairs a stale voice to the model’s first pack', () => {
    expect(voiceForModel(withVoices(['af_bella', 'am_adam']), 'nope')).toBe('af_bella');
  });

  it('selects the first pack when no voice is set yet', () => {
    expect(voiceForModel(withVoices(['af_bella']), undefined)).toBe('af_bella');
  });

  it('sends no voice to a model with no voice packs', () => {
    expect(voiceForModel(withVoices(), 'af_bella')).toBeUndefined();
    expect(voiceForModel(null, 'af_bella')).toBeUndefined();
  });
});
