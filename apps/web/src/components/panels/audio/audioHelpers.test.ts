import { describe, expect, it } from 'vitest';
import type { AudioModel } from '@lofiaistudio/shared';
import type { AudioResult, TranscriptionResult, SynthesisResult } from '@/stores/audioStore';
import {
  audioProviderOptions,
  dayBucket,
  deviceLabel,
  formatAudioDuration,
  resultMeta,
  resultSubtitle,
  resultTitle,
  runModeCopy,
  runtimePillLabel,
  SAMPLE_PROMPTS,
  synthesisFilename,
  transcriptExport,
  transcriptLines,
} from './audioHelpers';

const transcription = (overrides: Partial<TranscriptionResult> = {}): TranscriptionResult => ({
  id: 't1',
  text: 'hello world',
  duration: 5,
  audioFileName: 'meeting-notes.m4a',
  timestamp: new Date('2026-01-03T00:00:00Z'),
  ...overrides,
});

const synthesis = (overrides: Partial<SynthesisResult> = {}): SynthesisResult => ({
  id: 's1',
  text: 'welcome aboard',
  audioUrl: 'blob:speech',
  duration: 9,
  timestamp: new Date('2026-01-02T00:00:00Z'),
  voice: 'default',
  ...overrides,
});

const asResult = (data: TranscriptionResult | SynthesisResult): AudioResult =>
  'audioFileName' in data ? { type: 'transcription', data } : { type: 'synthesis', data };

describe('formatAudioDuration', () => {
  it('renders m:ss and rounds to the nearest second', () => {
    expect(formatAudioDuration(0)).toBe('0:00');
    expect(formatAudioDuration(4.6)).toBe('0:05');
    expect(formatAudioDuration(72)).toBe('1:12');
    expect(formatAudioDuration(95)).toBe('1:35');
  });

  it('never renders NaN for a duration an engine did not report', () => {
    expect(formatAudioDuration(undefined)).toBe('0:00');
    expect(formatAudioDuration(Number.NaN)).toBe('0:00');
    expect(formatAudioDuration(-3)).toBe('0:00');
  });
});

describe('dayBucket', () => {
  const now = new Date(2026, 5, 15, 9, 0, 0);

  it('buckets by local calendar day, not elapsed time', () => {
    expect(dayBucket(new Date(2026, 5, 15, 0, 30), now)).toBe('Today');
    expect(dayBucket(new Date(2026, 5, 14, 23, 50), now)).toBe('Yesterday');
  });

  it('uses the weekday inside the last week and M/D beyond it', () => {
    const weekday = dayBucket(new Date(2026, 5, 12, 12, 0, 0), now);
    expect(weekday).not.toBe('Today');
    expect(weekday).not.toBe('Yesterday');
    // Locale-dependent text, so assert the branch rather than the spelling.
    expect(weekday).not.toMatch(/^\d+\/\d+$/);

    expect(dayBucket(new Date(2026, 4, 2, 12, 0, 0), now)).toBe('5/2');
  });
});

describe('deviceLabel / runtimePillLabel', () => {
  it('labels the compute device, defaulting to CPU', () => {
    expect(deviceLabel(undefined)).toBe('CPU');
    expect(deviceLabel('cpu')).toBe('CPU');
    expect(deviceLabel('gpu')).toBe('GPU');
    expect(deviceLabel('cuda')).toBe('CUDA');
  });

  it('only claims a device for the runtime that reads it', () => {
    expect(runtimePillLabel('whisper-base', 'cpu', 'transformers')).toBe('whisper-base · CPU');
    expect(runtimePillLabel('qwen3-tts', 'gpu', 'qwen3-tts')).toBe('qwen3-tts');
  });

  it('says so when nothing is selected', () => {
    expect(runtimePillLabel(null, 'cpu', 'transformers')).toBe('No model selected');
  });
});

describe('runModeCopy', () => {
  it('claims locality only for a local execution mode', () => {
    expect(runModeCopy('local')).toBe('Mode: local · nothing leaves this machine');
    expect(runModeCopy('cloud')).toContain('sent to the selected provider');
  });
});

describe('result presentation', () => {
  it('titles a transcription with its file and a synthesis with its text', () => {
    expect(resultTitle(asResult(transcription()))).toBe('meeting-notes.m4a');
    expect(resultTitle(asResult(synthesis()))).toBe('welcome aboard');
  });

  it('subtitles a transcription with its text and a synthesis with its settings', () => {
    expect(resultSubtitle(asResult(transcription()))).toBe('hello world');
    expect(resultSubtitle(asResult(synthesis({ modelName: 'mms-tts-eng', speed: 1.2 })))).toBe('mms-tts-eng · 1.2×');
  });

  it('records the model and speed it was made with, without guessing', () => {
    expect(resultMeta(asResult(transcription({ modelName: 'whisper-base', duration: 72 })))).toBe(
      'whisper-base · 1:12',
    );
    expect(resultMeta(asResult(synthesis({ modelName: 'mms-tts-eng', speed: 1 })))).toBe('mms-tts-eng · 1.0×');
    // Older entries have no model: fall back to the voice, then a neutral label.
    expect(resultMeta(asResult(synthesis({ voice: 'narrator' })))).toBe('narrator');
    expect(resultMeta(asResult(transcription({ modelName: undefined })))).toBe('model unknown · 0:05');
  });

  it('names a synthesis download after its id', () => {
    expect(synthesisFilename(synthesis({ id: 'abcdef123456' }))).toBe('speech-abcdef12.wav');
  });
});

describe('audioProviderOptions', () => {
  const model = (runtime: string): AudioModel => ({
    id: `${runtime}-stt`,
    name: `${runtime}-stt`,
    modality: 'audio',
    status: 'unloaded',
    runtime: runtime as AudioModel['runtime'],
    type: 'stt',
  });

  it('lists each runtime once and always offers the built-in engine', () => {
    expect(audioProviderOptions([model('transformers'), model('unsloth'), model('unsloth')])).toEqual([
      'transformers',
      'unsloth',
    ]);
  });

  it('offers the built-in engine even with no model installed', () => {
    expect(audioProviderOptions([])).toEqual(['transformers']);
  });
});

describe('SAMPLE_PROMPTS', () => {
  it('offers labelled, non-empty samples', () => {
    expect(SAMPLE_PROMPTS.length).toBeGreaterThan(0);
    for (const sample of SAMPLE_PROMPTS) {
      expect(sample.label).toBeTruthy();
      expect(sample.text.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('transcriptLines', () => {
  it('splits a paragraph transcript into untimed rows', () => {
    expect(transcriptLines(transcription({ text: 'First idea.\n\nSecond idea.' }))).toEqual([
      { at: null, text: 'First idea.' },
      { at: null, text: 'Second idea.' },
    ]);
  });

  it('keeps a single-paragraph transcript on one row', () => {
    expect(transcriptLines(transcription())).toEqual([{ at: null, text: 'hello world' }]);
  });

  it('timestamps rows once an engine reports segments', () => {
    const result = transcription({
      segments: [
        { start: 0, end: 4, text: 'Okay, so here is the plan.' },
        { start: 65, end: 70, text: 'Then record the demo.' },
      ],
    });
    expect(transcriptLines(result)).toEqual([
      { at: '0:00', text: 'Okay, so here is the plan.' },
      { at: '1:05', text: 'Then record the demo.' },
    ]);
  });
});

describe('transcriptExport', () => {
  it('exports plain text while no timing exists', () => {
    expect(transcriptExport(transcription())).toEqual({
      filename: 'meeting-notes.txt',
      content: 'hello world',
      label: 'TXT',
    });
  });

  it('exports a real SubRip document once segments exist', () => {
    const exported = transcriptExport(
      transcription({
        segments: [{ start: 0, end: 4.5, text: 'Okay, so here is the plan.' }],
      }),
    );
    expect(exported.label).toBe('SRT');
    expect(exported.filename).toBe('meeting-notes.srt');
    expect(exported.content).toBe('1\n00:00:00,000 --> 00:00:04,500\nOkay, so here is the plan.\n');
  });

  it('falls back to an id-based name when the source file is unknown', () => {
    expect(transcriptExport(transcription({ audioFileName: '', id: 'abcdef123456' })).filename).toBe(
      'transcript-abcdef12.txt',
    );
  });
});
