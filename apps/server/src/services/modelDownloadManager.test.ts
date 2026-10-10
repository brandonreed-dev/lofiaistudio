import { describe, it, expect, vi } from 'vitest';
import { ModelDownloadManager, modalityForPipelineTag, quantizationForFileName } from './modelDownloadManager.js';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    headers: new Headers(),
  } as unknown as Response;
}

describe('modalityForPipelineTag', () => {
  it('maps image pipeline tags to the image modality', () => {
    expect(modalityForPipelineTag('text-to-image')).toBe('image');
    expect(modalityForPipelineTag('image-to-image')).toBe('image');
  });

  it('maps audio pipeline tags to the audio modality', () => {
    expect(modalityForPipelineTag('automatic-speech-recognition')).toBe('audio');
    expect(modalityForPipelineTag('text-to-speech')).toBe('audio');
  });

  it('defaults unknown tags to text (GGUF repos are mostly LLMs)', () => {
    expect(modalityForPipelineTag('text-generation')).toBe('text');
    expect(modalityForPipelineTag(undefined)).toBe('text');
  });
});

describe('quantizationForFileName', () => {
  it('extracts GGUF quantization labels', () => {
    expect(quantizationForFileName('Qwen2.5-0.5B-Instruct-Q4_K_M.gguf')).toBe('Q4_K_M');
    expect(quantizationForFileName('model-IQ4_XS.gguf')).toBe('IQ4_XS');
    expect(quantizationForFileName('model-F16.gguf')).toBe('F16');
  });

  it('returns undefined when there is no quantization label', () => {
    expect(quantizationForFileName('readme.txt')).toBeUndefined();
  });
});

describe('ModelDownloadManager.searchCatalog', () => {
  it('normalizes HuggingFace results and filters by modality', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          id: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF',
          pipeline_tag: 'text-generation',
          downloads: 12345,
          likes: 42,
          tags: ['gguf', 'license:apache-2.0'],
        },
        {
          id: 'someone/video-model',
          pipeline_tag: 'text-to-video',
          downloads: 10,
          likes: 1,
          tags: [],
        },
      ]),
    );
    const manager = new ModelDownloadManager({ fetchImpl });

    const all = await manager.searchCatalog('qwen');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({
      repoId: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF',
      author: 'bartowski',
      name: 'Qwen2.5-0.5B-Instruct-GGUF',
      modality: 'text',
      source: 'huggingface',
      license: 'apache-2.0',
    });

    const videos = await manager.searchCatalog('video', 'video');
    expect(videos).toHaveLength(1);
    expect(videos[0].modality).toBe('video');
  });

  it('throws a descriptive error when the Hub API fails', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 500 } as Response);
    const manager = new ModelDownloadManager({ fetchImpl });
    await expect(manager.searchCatalog('qwen')).rejects.toThrow('HTTP 500');
  });

  it('searches both speech directions for the audio modality', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse([
          { id: 'Xenova/whisper-tiny', pipeline_tag: 'automatic-speech-recognition', downloads: 100, tags: [] },
        ]),
      )
      .mockResolvedValueOnce(
        jsonResponse([
          { id: 'Xenova/mms-tts-eng', pipeline_tag: 'text-to-speech', downloads: 50, tags: [] },
          // A repo returned by both pages must appear once.
          { id: 'Xenova/whisper-tiny', pipeline_tag: 'automatic-speech-recognition', downloads: 100, tags: [] },
        ]),
      );
    const manager = new ModelDownloadManager({ fetchImpl });

    const audio = await manager.searchCatalog('mms', 'audio');

    // Without the second tag the text-to-speech side of the Audio panel could
    // never get a downloadable ONNX model.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls[0]).toContain('pipeline_tag=automatic-speech-recognition');
    expect(urls[1]).toContain('pipeline_tag=text-to-speech');
    expect(audio.map((model) => model.repoId)).toEqual(['Xenova/whisper-tiny', 'Xenova/mms-tts-eng']);
    expect(audio.every((model) => model.modality === 'audio')).toBe(true);
  });

  it('maps GGUF tree entries to catalog files with quantization', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        { path: 'sub/Qwen2.5-Q4_K_M.gguf', size: 100, lfs: { size: 398_000_000 } },
        { path: 'README.md', size: 42 },
      ]),
    );
    const manager = new ModelDownloadManager({ fetchImpl });
    const files = await manager.getRepoFiles('bartowski/Qwen2.5-0.5B-Instruct-GGUF');
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      path: 'sub/Qwen2.5-Q4_K_M.gguf',
      fileName: 'Qwen2.5-Q4_K_M.gguf',
      size: 398_000_000,
      quantization: 'Q4_K_M',
    });
  });

  it('lists ONNX/transformers.js assets for audio repos instead of GGUF weights', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        { path: 'config.json', size: 800 },
        { path: 'onnx/encoder_model.onnx', size: 100, lfs: { size: 30_000_000 } },
        { path: 'onnx/decoder_model_merged.onnx_data', size: 200 },
        { path: 'README.md', size: 42 },
        { path: 'pytorch_model.bin', size: 400 },
      ]),
    );
    const manager = new ModelDownloadManager({ fetchImpl });

    const files = await manager.getRepoFiles('Xenova/whisper-tiny', 'audio');

    // Audio repos nest their weights, so the tree has to be listed recursively.
    expect(fetchImpl.mock.calls[0][0]).toContain('/models/Xenova/whisper-tiny/tree/main?recursive=true');
    expect(files.map((file) => file.path)).toEqual([
      'config.json',
      'onnx/encoder_model.onnx',
      'onnx/decoder_model_merged.onnx_data',
    ]);
    expect(files[1]).toMatchObject({
      fileName: 'encoder_model.onnx',
      size: 30_000_000,
    });
    // Audio repos carry no quantization label, so the key is absent rather than
    // present-and-undefined — which is what `exactOptionalPropertyTypes` requires.
    // The serialized payload is unchanged either way.
    expect(files[1]?.quantization).toBeUndefined();
  });

  it('includes voice packs for voice-capable TTS repos', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        { path: 'config.json', size: 800 },
        { path: 'onnx/model_quantized.onnx', size: 100, lfs: { size: 38_000_000 } },
        { path: 'voices/F1.bin', size: 522_240, lfs: { size: 522_240 } },
        // Full-precision *model* weights stay out: only the voices/ packs come in.
        { path: 'pytorch_model.bin', size: 400 },
      ]),
    );
    const manager = new ModelDownloadManager({ fetchImpl });

    const files = await manager.getRepoFiles('onnx-community/Supertonic-TTS-ONNX', 'audio');

    expect(files.map((file) => file.path)).toEqual(['config.json', 'onnx/model_quantized.onnx', 'voices/F1.bin']);
  });

  it('passes the repoId as a literal path to the Hub (no %2F encoding)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([{ path: 'model.gguf', size: 5, lfs: { size: 10 } }]));
    const manager = new ModelDownloadManager({ fetchImpl });
    await manager.getRepoFiles('bartowski/Qwen2.5-0.5B-Instruct-GGUF');
    const url = fetchImpl.mock.calls[0][0];
    expect(url).toContain('/models/bartowski/Qwen2.5-0.5B-Instruct-GGUF/tree/main');
    expect(url).not.toContain('%2F');
  });

  it('rejects malformed or traversal-prone repo ids', async () => {
    const manager = new ModelDownloadManager({ fetchImpl: vi.fn() });
    await expect(manager.getRepoFiles('no-slash')).rejects.toThrow('Invalid HuggingFace repo id');
    await expect(manager.getRepoFiles('..%2F..%2Fetc')).rejects.toThrow('Invalid HuggingFace repo id');
    await expect(manager.getRepoFiles('/leading/slash')).rejects.toThrow('Invalid HuggingFace repo id');
  });
});
