import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { TransformersAudioAdapter } from './transformers.js';
import { encodeWav } from './wav.js';

// The adapter lazily `await import`s '@huggingface/transformers'; the mock
// intercepts that dynamic import so tests never load onnxruntime.
const state = vi.hoisted(() => ({
  pipelineCalls: [] as Array<{ task: string; model: string; options?: Record<string, unknown> }>,
  pipelineImpl: null as null | ((input: unknown, options?: Record<string, unknown>) => Promise<unknown>),
}));

vi.mock('@huggingface/transformers', () => ({
  pipeline: async (task: string, model: string, options?: Record<string, unknown>) => {
    state.pipelineCalls.push({ task, model, options });
    return (input: unknown, opts?: Record<string, unknown>) => state.pipelineImpl!(input, opts);
  },
}));

const WHISPER_CONFIG = JSON.stringify({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'] });
const KOKORO_CONFIG = JSON.stringify({ model_type: 'kokoro', architectures: ['KokoroForConditionalGeneration'] });

describe('TransformersAudioAdapter', () => {
  let modelsDir: string;
  const tempDirs: string[] = [];

  const makeModelDir = (name: string, config: string): string => {
    const dir = join(modelsDir, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), config);
    return dir;
  };

  beforeEach(() => {
    modelsDir = mkdtempSync(join(tmpdir(), 'lofiai-transformers-'));
    tempDirs.push(modelsDir);
    state.pipelineCalls.length = 0;
    state.pipelineImpl = null;
  });

  afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  });

  it('discovers downloaded model directories and classifies stt/tts', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    makeModelDir('kokoro-82m', KOKORO_CONFIG);
    mkdirSync(join(modelsDir, 'incomplete'), { recursive: true }); // no config.json

    const adapter = new TransformersAudioAdapter(modelsDir);
    const models = await adapter.getModels();

    expect(models).toHaveLength(2);
    const whisper = models.find((m) => m.id === 'whisper-tiny');
    const kokoro = models.find((m) => m.id === 'kokoro-82m');
    expect(whisper?.type).toBe('stt');
    expect(kokoro?.type).toBe('tts');
    expect(whisper?.runtime).toBe('transformers');
    expect(existsSync(whisper!.localPath!)).toBe(true);
  });

  it('reports a connected status with discovered models', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    const adapter = new TransformersAudioAdapter(modelsDir);
    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);
    const status = await adapter.getStatus();
    expect(status.type).toBe('transformers');
    expect(status.models).toHaveLength(1);
  });

  it('transcribes WAV input through the ASR pipeline (with resampling)', async () => {
    const dir = makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: '  hello world  ' });

    const adapter = new TransformersAudioAdapter(modelsDir);
    // 1 second of 8 kHz audio → must be upsampled to 16 kHz before the pipeline.
    const wav = encodeWav(new Float32Array(8000).fill(0.1), 8000);
    const result = await adapter.transcribe('whisper-tiny', `data:audio/wav;base64,${wav.toString('base64')}`, {
      language: 'en',
    });

    expect(result.text).toBe('hello world');
    expect(result.duration).toBeCloseTo(1, 1);
    expect(state.pipelineCalls).toHaveLength(1);
    expect(state.pipelineCalls[0].task).toBe('automatic-speech-recognition');
    expect(state.pipelineCalls[0].model.toLowerCase()).toBe(join(dir).toLowerCase());
            expect(state.pipelineCalls[0].options).toMatchObject({ dtype: 'q8', local_files_only: true, device: 'wasm' });
  });

  it('rejects transcription when the model has not been downloaded', async () => {
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = encodeWav(new Float32Array(1600), 16000);
    await expect(
      adapter.transcribe('never-downloaded', `data:audio/wav;base64,${wav.toString('base64')}`, {})
    ).rejects.toThrow(/Model files not found/);
  });

  it('caches pipelines per model+task', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'x' });
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, {});
    await adapter.transcribe('whisper-tiny', wav, {});

    expect(state.pipelineCalls).toHaveLength(1);
  });

  it('synthesizes speech into a playable WAV data URL', async () => {
    makeModelDir('kokoro-82m', KOKORO_CONFIG);
    state.pipelineImpl = async () => ({
      audio: new Float32Array(24000).fill(0.5),
      sampling_rate: 24000,
    });

    const adapter = new TransformersAudioAdapter(modelsDir);
    const result = await adapter.synthesize('kokoro-82m', 'Hello there', { speed: 1 });

    expect(result.audioFile.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(result.duration).toBeCloseTo(1, 1);

    // The returned data URL must decode to a valid WAV of the same length.
    const payload = Buffer.from(result.audioFile.slice(result.audioFile.indexOf(',') + 1), 'base64');
    expect(payload.toString('ascii', 0, 4)).toBe('RIFF');
    expect(payload.length).toBe(44 + 24000 * 2);
  });

  it('load/unload bookkeeping marks the active model', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    const adapter = new TransformersAudioAdapter(modelsDir);

    expect(await adapter.loadModel('missing-model')).toBe(false);
    expect(await adapter.loadModel('whisper-tiny')).toBe(true);
    const after = (await adapter.getModels()).find((m) => m.id === 'whisper-tiny');
    expect(after?.status).toBe('loaded');
    await adapter.unloadModel('whisper-tiny');
    const cleared = (await adapter.getModels()).find((m) => m.id === 'whisper-tiny');
    expect(cleared?.status).toBe('unloaded');
  });

  it('maps repo ids to sanitized directory names', () => {
    expect(TransformersAudioAdapter.repoModelDir(join(modelsDir, 'audio'), 'onnx-community/whisper-base')).toBe(
      join(modelsDir, 'audio', 'whisper-base')
    );
  });
});