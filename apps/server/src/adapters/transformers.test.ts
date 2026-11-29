import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { TransformersAudioAdapter } from './transformers.js';
import { encodeWav } from './wav.js';
import { captureLogs } from '../test-utils/logCapture.js';

// The adapter lazily `await import`s '@huggingface/transformers'; the mock
// intercepts that dynamic import so tests never load onnxruntime.
const state = vi.hoisted(() => ({
  pipelineCalls: [] as Array<{ task: string; model: string; options?: Record<string, unknown> }>,
  pipelineImpl: null as null | ((input: unknown, options?: Record<string, unknown>) => Promise<unknown>),
  /** Device that `pipeline()` rejects, mimicking onnxruntime EP failures. */
  pipelineFailsFor: null as string | null,
  /** Kokoro is driven through the model class instead of the pipeline. */
  kokoro: {
    tokenizers: [] as string[],
    models: [] as string[],
    feeds: [] as Array<Record<string, { data?: Float32Array; dims?: number[] }>>,
    /** The last model object, so a test can read its patched `forward_params`. */
    last: null as null | { forward_params: string[] },
    waveform: new Float32Array([0.25, -0.25, 0.5, -0.5]),
  },
}));

vi.mock('@huggingface/transformers', () => ({
  pipeline: async (task: string, model: string, options?: Record<string, unknown>) => {
    state.pipelineCalls.push({ task, model, options });
    if (state.pipelineFailsFor && options?.device === state.pipelineFailsFor) {
      throw new Error(`Unsupported device: "${String(options.device)}". Should be one of: dml, webgpu, cpu.`);
    }
    return (input: unknown, opts?: Record<string, unknown>) => state.pipelineImpl!(input, opts);
  },
  AutoTokenizer: {
    // `from_pretrained` is the transformers.js API's own name; renaming it would stop the
    // double from standing in for the real module.
    // eslint-disable-next-line @typescript-eslint/naming-convention
    from_pretrained: async (path: string) => {
      state.kokoro.tokenizers.push(path);
      return () => ({ input_ids: { dims: [1, 4], data: new Int32Array(4) } });
    },
  },
  StyleTextToSpeech2Model: {
    // eslint-disable-next-line @typescript-eslint/naming-convention
    from_pretrained: async (path: string) => {
      state.kokoro.models.push(path);
      const model = Object.assign(
        async (inputs: Record<string, { data?: Float32Array; dims?: number[] }>) => {
          state.kokoro.feeds.push(inputs);
          return { waveform: { data: state.kokoro.waveform } };
        },
        { forward_params: [] as string[] },
      );
      state.kokoro.last = model;
      return model;
    },
  },
  Tensor: class {
    constructor(
      readonly type: string,
      readonly data: Float32Array,
      readonly dims: number[],
    ) {}
  },
}));

const WHISPER_CONFIG = JSON.stringify({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'] });
const KOKORO_CONFIG = JSON.stringify({ model_type: 'kokoro', architectures: ['KokoroForConditionalGeneration'] });
/** The stripped config `onnx-community/Kokoro-82M-v1.0-ONNX` actually ships. */
const KOKORO_ONNX_COMMUNITY_CONFIG = JSON.stringify({ model_type: 'style_text_to_speech_2' });
/** MMS-TTS: a VITS pipeline that does not read speaker embeddings. */
const VITS_CONFIG = JSON.stringify({ model_type: 'vits' });
/** SpeechT5/Supertonic read a speaker embedding; Supertonic requires one. */
const SPEECHT5_CONFIG = JSON.stringify({ model_type: 'speecht5' });
const SUPERTONIC_CONFIG = JSON.stringify({ model_type: 'supertonic' });
/** A repo the built-in engine cannot run, as downloaded: config + tokenizer only. */
const QWEN3_ASR_CONFIG = JSON.stringify({
  model_type: 'qwen3_asr',
  architectures: ['Qwen3ASRForConditionalGeneration'],
});

describe('TransformersAudioAdapter', () => {
  let modelsDir: string;
  const tempDirs: string[] = [];
  const originalDevice = process.env.LOFIAISTUDIO_AUDIO_DEVICE;

  /**
   * A downloaded model directory. `weights: false` writes the config without the
   * `onnx/` payload, which is what a repo that ships no ONNX assets leaves behind.
   * `voices` writes voice packs into `voiceDir` (default `voices`); each pack has
   * two 256-float rows, so row selection is observable (row 0 is 0.1, row 1 is 0.9).
   */
  const makeModelDir = (
    name: string,
    config: string,
    {
      weights = true,
      voices = [],
      voiceDir = 'voices',
    }: { weights?: boolean; voices?: string[]; voiceDir?: string } = {},
  ): string => {
    const dir = makeModelDirIn(modelsDir, name, config, { weights });
    for (const voice of voices) {
      const voicesDir = join(dir, voiceDir);
      mkdirSync(voicesDir, { recursive: true });
      const pack = new Float32Array(2 * 256);
      pack.fill(0.1, 0, 256);
      pack.fill(0.9, 256);
      writeFileSync(join(voicesDir, `${voice}.bin`), Buffer.from(pack.buffer));
    }
    return dir;
  };

  /**
   * A downloaded repo directory under an arbitrary models folder (audio or embeddings).
   * `weights: false` writes the config without the `onnx/` payload, which is what a repo
   * that ships no ONNX assets leaves behind.
   */
  const makeModelDirIn = (baseDir: string, name: string, config: string, { weights = true } = {}): string => {
    const dir = join(baseDir, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.json'), config);
    if (weights) {
      mkdirSync(join(dir, 'onnx'), { recursive: true });
      writeFileSync(join(dir, 'onnx', 'model.onnx'), 'onnx');
    }
    return dir;
  };

  beforeEach(() => {
    modelsDir = mkdtempSync(join(tmpdir(), 'lofiai-transformers-'));
    tempDirs.push(modelsDir);
    state.pipelineCalls.length = 0;
    state.pipelineImpl = null;
    state.pipelineFailsFor = null;
    state.kokoro.tokenizers.length = 0;
    state.kokoro.models.length = 0;
    state.kokoro.feeds.length = 0;
    state.kokoro.last = null;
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

  it('lists a Kokoro model whose config only names its architecture class', async () => {
    // The real download (onnx-community/Kokoro-82M-ONNX) carries no "kokoro"
    // string, so a name-only classifier left it invisible in the panel.
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG);

    const models = await new TransformersAudioAdapter(modelsDir).getModels();

    expect(models.map((model) => `${model.id}:${model.type}`)).toEqual(['Kokoro-82M-ONNX:tts']);
  });

  describe('with a bundled root', () => {
    beforeEach(() => {
      // The bundle's audio root, plus the embeddings sibling the constructor derives from it.
      const bundled = mkdtempSync(join(tmpdir(), 'lofiai-transformers-bundled-'));
      tempDirs.push(bundled);
      makeModelDirIn(join(bundled, 'audio'), 'whisper-tiny', WHISPER_CONFIG);
      makeModelDirIn(
        join(bundled, 'embeddings'),
        'bge-small-en',
        JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
      );
      bundledAudio = join(bundled, 'audio');
    });

    let bundledAudio: string;

    it('lists an audio repo that lives only in the bundle', async () => {
      const models = await new TransformersAudioAdapter(modelsDir, undefined, [bundledAudio]).getModels();

      // Both halves come from the bundle's tree: the audio repo, and the encoder beside it.
      expect(models.map((model) => `${model.id}:${model.type}`)).toEqual(['whisper-tiny:stt', 'bge-small-en:embed']);
      // The listed path points into the bundle, so loading reads the shipped weights.
      expect(models[0]?.localPath).toBe(join(bundledAudio, 'whisper-tiny'));
    });

    it('lets the downloaded copy win when both roots hold the same repo', async () => {
      makeModelDir('whisper-tiny', WHISPER_CONFIG);

      const models = await new TransformersAudioAdapter(modelsDir, undefined, [bundledAudio]).getModels();

      expect(models.filter((model) => model.id === 'whisper-tiny')).toHaveLength(1);
      expect(models[0]?.localPath).toBe(join(modelsDir, 'whisper-tiny'));
    });

    it('finds the bundled embedding repos beside the bundled audio root', async () => {
      // `extraEmbeddingsDirs` is derived as `<root>/../embeddings`, the same rule the primary uses.
      const models = await new TransformersAudioAdapter(modelsDir, undefined, [bundledAudio]).getModels();

      expect(models.find((model) => model.id === 'bge-small-en')?.type).toBe('embed');
    });

    it('marks the bundle-sourced models and not the downloaded ones', async () => {
      makeModelDir('whisper-tiny', WHISPER_CONFIG);

      const models = await new TransformersAudioAdapter(modelsDir, undefined, [bundledAudio]).getModels();

      // The downloaded repo shadows the bundled one, so it is not bundled…
      expect(models.find((model) => model.id === 'whisper-tiny')?.bundled).toBeUndefined();
      // …and the encoder that only the bundle ships is.
      expect(models.find((model) => model.id === 'bge-small-en')?.bundled).toBe(true);
    });
  });

  it('lists an installed embedding encoder from models/embeddings as a text model', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(
      embeddingsDir,
      'all-MiniLM-L6-v2',
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );

    const models = await new TransformersAudioAdapter(modelsDir, embeddingsDir).getModels();

    const encoder = models.find((model) => model.id === 'all-MiniLM-L6-v2');
    // Text, not audio: `embeddingModels` in the vector indexer filters on modality, so this
    // is what makes an installed encoder appear in the vector picker.
    expect(encoder?.modality).toBe('text');
    expect(encoder?.type).toBe('embed');
    expect(encoder?.runtime).toBe('transformers');
    expect(encoder?.metadata).toMatchObject({ task: 'feature-extraction' });
  });

  it('keeps a speech model out of the embedding list, and vice versa', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    // A Whisper repo in the embeddings folder is not a text encoder …
    makeModelDirIn(embeddingsDir, 'whisper-tiny', WHISPER_CONFIG);
    // … and a BERT encoder in the audio folder is not an audio model.
    makeModelDir('MiniLM-speech', JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }));

    const models = await new TransformersAudioAdapter(modelsDir, embeddingsDir).getModels();

    expect(models).toEqual([]);
  });

  it('embeds through a feature-extraction pipeline built from the embeddings directory', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(
      embeddingsDir,
      'all-MiniLM-L6-v2',
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );
    state.pipelineImpl = async (input) => {
      const texts = input as string[];
      return { tolist: () => texts.map((text) => [text.length, 1, 0]) };
    };

    const vectors = await new TransformersAudioAdapter(modelsDir, embeddingsDir).embedTexts('all-MiniLM-L6-v2', [
      'hi',
      'three',
    ]);

    expect(vectors).toEqual([
      [2, 1, 0],
      [5, 1, 0],
    ]);
    expect(state.pipelineCalls[0]?.task).toBe('feature-extraction');
    // Built from `models/embeddings/...`, not from the audio directory.
    expect(state.pipelineCalls[0]?.model).toBe(join(embeddingsDir, 'all-MiniLM-L6-v2'));
  });

  it('asks for mean pooling and normalised vectors, which is what similarity needs', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(embeddingsDir, 'bge-small-en', JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }));
    let options: Record<string, unknown> | undefined;
    state.pipelineImpl = async (_input, opts) => {
      options = opts;
      return { tolist: () => [[1, 0]] };
    };

    await new TransformersAudioAdapter(modelsDir, embeddingsDir).embedTexts('bge-small-en', ['x']);

    expect(options).toMatchObject({ pooling: 'mean', normalize: true });
  });

  it('returns nothing for no input without loading a model', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(
      embeddingsDir,
      'all-MiniLM-L6-v2',
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );

    expect(await new TransformersAudioAdapter(modelsDir, embeddingsDir).embedTexts('all-MiniLM-L6-v2', [])).toEqual([]);
    expect(state.pipelineCalls).toHaveLength(0);
  });

  it('refuses a vector count that does not match the input count', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(
      embeddingsDir,
      'all-MiniLM-L6-v2',
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );
    state.pipelineImpl = async () => ({ tolist: () => [[1, 0]] });

    // Two inputs, one vector: indexing that would pair a document with a stranger's embedding.
    await expect(
      new TransformersAudioAdapter(modelsDir, embeddingsDir).embedTexts('all-MiniLM-L6-v2', ['a', 'b']),
    ).rejects.toThrow(/1 vector\(s\) for 2 input\(s\)/);
  });

  it('names the embeddings directory when the model is not there', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');

    await expect(
      new TransformersAudioAdapter(modelsDir, embeddingsDir).embedTexts('missing-encoder', ['x']),
    ).rejects.toThrow(/Embedding model files not found for 'missing-encoder'/);
  });

  it('warms the embedding pipeline on load, like the audio path does', async () => {
    const embeddingsDir = join(modelsDir, 'embeddings');
    makeModelDirIn(
      embeddingsDir,
      'all-MiniLM-L6-v2',
      JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }),
    );
    state.pipelineImpl = async () => ({ tolist: () => [[1, 0]] });

    const adapter = new TransformersAudioAdapter(modelsDir, embeddingsDir);
    expect(await adapter.loadModel('all-MiniLM-L6-v2')).toBe(true);

    expect(state.pipelineCalls[0]?.task).toBe('feature-extraction');
  });

  it('skips a config-only download, which has no ONNX weights to run', async () => {
    makeModelDir('Qwen3-ASR-1.7B', QWEN3_ASR_CONFIG, { weights: false });
    makeModelDir('whisper-tiny', WHISPER_CONFIG);

    const models = await new TransformersAudioAdapter(modelsDir).getModels();

    // The Qwen3 repo is safetensors-only (and not a family this release runs), so
    // the download leaves config files behind and nothing loadable. Offering it
    // would put a model in the picker that can only fail.
    expect(models.map((model) => model.id)).toEqual(['whisper-tiny']);
  });

  it('advertises a Kokoro model’s voice packs and its 24 kHz rate', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG, { voices: ['am_adam', 'af_bella'] });

    const models = await new TransformersAudioAdapter(modelsDir).getModels();

    expect(models[0]).toMatchObject({
      type: 'tts',
      voices: ['af_bella', 'am_adam'],
      sampleRate: 24000,
      metadata: { engine: 'transformers.js', family: 'style_text_to_speech_2' },
    });
  });

  it('advertises voice packs from spkemb/ and speaker_embeddings/ too', async () => {
    makeModelDir('Supertonic-TTS', SUPERTONIC_CONFIG, { voices: ['F1'], voiceDir: 'speaker_embeddings' });
    makeModelDir('SpeechT5', SPEECHT5_CONFIG, { voices: ['F2'], voiceDir: 'spkemb' });

    const models = await new TransformersAudioAdapter(modelsDir).getModels();

    expect(models.find((model) => model.id === 'Supertonic-TTS')?.voices).toEqual(['F1']);
    expect(models.find((model) => model.id === 'SpeechT5')?.voices).toEqual(['F2']);
  });

  it('synthesizes with Kokoro through the model class, not the pipeline', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG, { voices: ['af_bella', 'am_adam'] });
    const adapter = new TransformersAudioAdapter(modelsDir);

    const result = await adapter.synthesize('Kokoro-82M-ONNX', 'Hello', { voice: 'am_adam' });

    // `pipeline('text-to-speech')` is `text-to-audio`, whose candidate classes do
    // not include this family — the model class is driven directly instead.
    expect(state.pipelineCalls).toHaveLength(0);
    expect(state.kokoro.models).toHaveLength(1);
    // The class only feeds the keys it declares, so Kokoro's own inputs must be in
    // that list or the ONNX session fails with "Missing … style, speed".
    expect(state.kokoro.last?.forward_params).toEqual(['input_ids', 'style', 'speed']);

    const feed = state.kokoro.feeds[0]!;
    expect(feed.style?.dims).toEqual([1, 256]);
    // 4 tokens clamp to the last row of the 2-row pack (the 0.9 row).
    expect(feed.style?.data?.[0]).toBeCloseTo(0.9);
    expect(feed.speed?.data?.[0]).toBe(1);
    expect(result.voice).toBe('am_adam');

    const wav = Buffer.from(result.audioFile.split(',')[1]!, 'base64');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(result.duration).toBeCloseTo(state.kokoro.waveform.length / 24000);
  });

  it('defaults to the first voice and hands speed to the model', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG, { voices: ['af_bella', 'am_adam'] });
    const adapter = new TransformersAudioAdapter(modelsDir);

    const result = await adapter.synthesize('Kokoro-82M-ONNX', 'Hello', { speed: 1.5 });

    expect(result.voice).toBe('af_bella');
    // Kokoro's speed is its own parameter (pitch preserved), not a resample.
    expect(state.kokoro.feeds[0]?.speed?.data?.[0]).toBe(1.5);
  });

  it('names the voices it has when the requested one is missing', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG, { voices: ['af_bella', 'am_adam'] });
    const adapter = new TransformersAudioAdapter(modelsDir);

    await expect(adapter.synthesize('Kokoro-82M-ONNX', 'Hello', { voice: 'nope' })).rejects.toThrow(
      /Voice "nope" is not available \(available: af_bella, am_adam\)/,
    );
  });

  it('reports a Kokoro model with no voice packs instead of guessing', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG);
    const adapter = new TransformersAudioAdapter(modelsDir);

    await expect(adapter.synthesize('Kokoro-82M-ONNX', 'Hello', {})).rejects.toThrow(/no voice packs/);
  });

  it('loads a Kokoro model without touching the pipeline path', async () => {
    makeModelDir('Kokoro-82M-ONNX', KOKORO_ONNX_COMMUNITY_CONFIG, { voices: ['af_bella'] });
    const adapter = new TransformersAudioAdapter(modelsDir);

    expect(await adapter.loadModel('Kokoro-82M-ONNX')).toBe(true);

    expect(state.kokoro.tokenizers).toHaveLength(1);
    expect(state.pipelineCalls).toHaveLength(0);
    const listed = (await adapter.getModels()).find((model) => model.id === 'Kokoro-82M-ONNX');
    expect(listed?.status).toBe('loaded');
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
    const logs = captureLogs();

    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;
    await adapter.transcribe('whisper-tiny', wav, {});

    expect(state.pipelineCalls[0].options).toMatchObject({ device: 'cpu' });
    expect(logs.messages()).toContain('Ignoring LOFIAISTUDIO_AUDIO_DEVICE="wasm"');
    logs.restore();
  });

  it('honours a supported device override and falls back to cpu when it is rejected', async () => {
    makeModelDir('whisper-tiny', WHISPER_CONFIG);
    state.pipelineImpl = async () => ({ text: 'ok' });
    // 'dml' (DirectML) is offered on win32, but a build without it must not
    // turn every transcription into a hard failure.
    process.env.LOFIAISTUDIO_AUDIO_DEVICE = process.platform === 'win32' ? 'dml' : 'cpu';
    state.pipelineFailsFor = 'dml';
    const logs = captureLogs();

    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;
    const result = await adapter.transcribe('whisper-tiny', wav, {});

    expect(result.text).toBe('ok');
    expect(state.pipelineCalls.map((call) => call.options?.device)).toEqual(
      process.platform === 'win32' ? ['dml', 'cpu'] : ['cpu'],
    );
    logs.restore();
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
    const logs = captureLogs();
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });
    const second = await adapter.transcribe('whisper-tiny', wav, { device: 'gpu' });

    expect(second.text).toBe('ok');
    expect(state.pipelineCalls.map((call) => call.options?.device)).toEqual(['gpu', 'cpu']);
    expect(logs.messages()).toContain("device 'gpu' unusable");
    logs.restore();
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
    const logs = captureLogs();
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = `data:audio/wav;base64,${encodeWav(new Float32Array(1600), 16000).toString('base64')}`;

    await adapter.transcribe('whisper-tiny', wav, { device: 'wasm' as never });

    expect(state.pipelineCalls[0].options).toMatchObject({ device: 'cpu' });
    expect(logs.messages()).toContain('Ignoring requested device "wasm"');
    logs.restore();
  });

  it('passes a speaker-embedding family its voice pack bytes, not a bare name', async () => {
    makeModelDir('speecht5', SPEECHT5_CONFIG, { voices: ['F1'], voiceDir: 'spkemb' });
    const callOptions: Array<Record<string, unknown> | undefined> = [];
    state.pipelineImpl = async (_input, options) => {
      callOptions.push(options);
      return { audio: new Float32Array(240), sampling_rate: 24000 };
    };
    const adapter = new TransformersAudioAdapter(modelsDir);

    await adapter.synthesize('speecht5', 'Hello', { device: 'cpu', voice: 'F1' });
    // No voice named: a single-voice model still gets its first pack.
    await adapter.synthesize('speecht5', 'Hello', { device: 'cpu' });

    expect(state.pipelineCalls).toHaveLength(1);
    const embedding = callOptions[0]?.speaker_embeddings as Float32Array;
    // The library would otherwise call `fetch('F1')`: the pack must arrive as bytes.
    expect(embedding).toBeInstanceOf(Float32Array);
    expect(embedding).toHaveLength(512);
    expect(embedding[0]).toBeCloseTo(0.1);
    expect(callOptions[1]?.speaker_embeddings).toBeInstanceOf(Float32Array);
  });

  it('does not send a voice to a family that ignores speaker embeddings', async () => {
    makeModelDir('mms-tts-eng', VITS_CONFIG, { voices: ['af_bella'] });
    const callOptions: Array<Record<string, unknown> | undefined> = [];
    state.pipelineImpl = async (_input, options) => {
      callOptions.push(options);
      return { audio: new Float32Array(240), sampling_rate: 16000 };
    };
    const adapter = new TransformersAudioAdapter(modelsDir);

    await adapter.synthesize('mms-tts-eng', 'Hello', { device: 'cpu', voice: 'af_bella' });

    // VITS/MMS ignores the option; sending it is unnecessary and was how a stale
    // voice reached a model that has no voice support.
    expect(callOptions[0]).toEqual({});
  });

  it('explains a speaker-embedding family that ships no voice pack', async () => {
    makeModelDir('speecht5', SPEECHT5_CONFIG);
    const adapter = new TransformersAudioAdapter(modelsDir);

    await expect(adapter.synthesize('speecht5', 'Hello', { device: 'cpu' })).rejects.toThrow(/needs a voice pack/);
  });

  it('rejects transcription when the model has not been downloaded', async () => {
    const adapter = new TransformersAudioAdapter(modelsDir);
    const wav = encodeWav(new Float32Array(1600), 16000);
    await expect(
      adapter.transcribe('never-downloaded', `data:audio/wav;base64,${wav.toString('base64')}`, {}),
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
      join(modelsDir, 'audio', 'whisper-base'),
    );
  });
});

describe('TransformersAudioAdapter — lifecycle and capability', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lofiai-transformers-life-'));
  });

  it('declares the audio modality it serves', () => {
    expect(new TransformersAudioAdapter(dir).getSupportedModalities()).toEqual(['audio']);
  });

  it('disconnects cleanly, dropping its cached pipelines and models', async () => {
    const adapter = new TransformersAudioAdapter(dir);
    await adapter.connect();
    expect((await adapter.getStatus()).connected).toBe(true);

    await adapter.disconnect();

    expect((await adapter.getStatus()).connected).toBe(false);
    // A second disconnect is a no-op rather than a throw.
    await expect(adapter.disconnect()).resolves.toBeUndefined();
  });
});
