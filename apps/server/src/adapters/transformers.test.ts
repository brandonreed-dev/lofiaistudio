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
  /** Device that `pipeline()` rejects, mimicking onnxruntime EP failures. */
  pipelineFailsFor: null as string | null,
}));

vi.mock('@huggingface/transformers', () => ({
  pipeline: async (task: string, model: string, options?: Record<string, unknown>) => {
    state.pipelineCalls.push({ task, model, options });
    if (state.pipelineFailsFor && options?.device === state.pipelineFailsFor) {
      throw new Error(`Unsupported device: "${String(options.device)}". Should be one of: dml, webgpu, cpu.`);
    }
    return (input: unknown, opts?: Record<string, unknown>) => state.pipelineImpl!(input, opts);
  },
}));

const WHISPER_CONFIG = JSON.stringify({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'] });
const KOKORO_CONFIG = JSON.stringify({ model_type: 'kokoro', architectures: ['KokoroForConditionalGeneration'] });

describe('TransformersAudioAdapter', () => {
  let modelsDir: string;
  const tempDirs: string[] = [];
  const originalDevice = process.env.LOFIAISTUDIO_AUDIO_DEVICE;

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
    state.pipelineFailsFor = null;
    delete process.env.LOFIAISTUDIO_AUDIO_DEVICE;
  });

  afterAll(() => {
    if (originalDevice === undefined) delete process.env.LOFIAISTUDIO_AUDIO_DEVICE;
    else process.env.LOFIAISTUDIO_AUDIO_DEVICE = originalDevice;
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
    // Node has no `wasm` execution provider: sessions must run on cpu unless
    // an accelerator was opted into (see LOFIAISTUDIO_AUDIO_DEVICE).
    expect(state.pipelineCalls[0].options).toMatchObject({ dtype: 'q8', local_files_only: true, device: 'cpu' });
  });

  it('ignores a device onnxruntime-node cannot run (wasm) and uses cpu', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    process.env.LOFIAISTUDIO_AUDIO_DEVICE = 'wasm';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;
    await adapter.transcribe('whisper-tiny', wav, {});

    expect(state.pipelineCalls[0].options).toMatchObject({ device: 'cpu' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ignoring LOFIAISTUDIO_AUDIO_DEVICE="wasm"'));
    warn.mockRestore();
  });

  it('honours a supported device override and falls back to cpu when it is rejected', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    // 'dml' (DirectML) is offered on win32, but a build without it must not
    // turn every transcription into a hard failure.
    process.env.LOFIAISTUDIO_AUDIO_DEVICE = process.platform === 'win32' ? 'dml' : 'cpu';
    state.pipelineFailsFor = 'dml';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;
    const result = await adapter.transcribe('whisper-tiny', wav, {});

    expect(result.text).toBe('ok');
    expect(state.pipelineCalls.map((call) => call.options?.device)).toEqual(
      process.platform === 'win32' ? ['dml', 'cpu'] : ['cpu'],
    );
    warn.mockRestore();
  });

  it('runs on the device the request asks for and caches one session per device', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });
    await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });
    await adapter.transcribe('whisper-tiny', wav, { device: 'cpu' });

    // gpu once (second call is a cache hit), then cpu — sessions are keyed by
    // device so switching back and forth never rebuilds the old one.
    expect(state.pipelineCalls.map((call) => call.options?.device)).toEqual(['gpu', 'cpu']);
  });

  it('falls back to cpu for a rejected requested device and stops retrying it', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    state.pipelineFailsFor = 'gpu';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });
    const second = await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });

    expect(second.text).toBe('ok');
    expect(state.pipelineCalls.map((call) => call.options?.device)).toEqual(['gpu', 'cpu']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("device 'gpu' unusable"));
    warn.mockRestore();
  });

  it('pins execution providers for accelerator devices so the CPU EP stays available', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });
    await adapter.transcribe('whisper-tiny', wav, { device: 'cpu' });

    // DirectML (and friends) refuse a session without a CPU EP, so accelerator
    // requests carry an explicit list that ends in cpu.
    const gpuOptions = state.pipelineCalls[0].options as { session_options?: { executionProviders?: string[] } };
    expect(gpuOptions.session_options?.executionProviders?.length).toBeGreaterThan(1);
    expect(gpuOptions.session_options?.executionProviders?.at(-1)).toBe('cpu');
    // A plain CPU request leaves the choice to transformers.js.
    expect(state.pipelineCalls[1].options).not.toHaveProperty('session_options');
  });

  it('ignores an unsupported requested device (wasm) and uses cpu', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'wasm' as never });

    expect(state.pipelineCalls[0].options).toMatchObject({ device: 'cpu' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Ignoring requested device "wasm"'));
    warn.mockRestore();
  });

  it('passes a requested voice through as speaker embeddings for TTS', async () => {
    makeModelDir('kokoro-82m', KOKORO_CONFIG);
    const callOptions: Array<Record<string, unknown> | undefined> = [];
    state.pipelineImpl = async (_input, options) => {
      callOptions.push(options);
      return { audio: new Float32Array(240), sampling_rate: 24000 };
    };
    const adapter = new TransformersAudioAdapter(modelsDir);

    await adapter.synthesize('kokoro-82m', 'Hello', { device: 'cpu', voice: 'voices/F1.bin' });
    // No voice on the second call: the same session is reused, without options.
    await adapter.synthesize('kokoro-82m', 'Hello', { device: 'cpu' });

    expect(state.pipelineCalls).toHaveLength(1);
    expect(callOptions[0]).toMatchObject({ speaker_embeddings: 'voices/F1.bin' });
    expect(callOptions[1]).toEqual({});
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