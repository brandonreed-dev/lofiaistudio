import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { EventEmitter } from 'events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelDownloadJob } from '@lofiaistudio/shared';
import {
  ModelDownloadManager,
  modalityForPipelineTag,
  quantizationForFileName,
  repoModelDirName,
  type DownloadFetch,
  type FetchResponseLike,
} from './modelDownloadManager.js';

/**
 * Job lifecycle tests.
 *
 * The search/tree half of this file came first and left the class at 23% — the
 * largest single gap in the server. What follows drives the job state machine and
 * the on-disk helpers.
 *
 * The download repository is stubbed: `updateJob` treats a falsy return from
 * `update` as "row missing" and re-adds, so the stub has to behave like the real
 * collection rather than swallow writes.
 */
const mocks = vi.hoisted(() => ({ jobs: [] as ModelDownloadJob[] }));

vi.mock('./repositories/index.js', () => ({
  downloadRepository: {
    // Returns copies, like the real collection does: it re-parses JSON on every
    // read, so mutating a returned row does not write through to the store.
    list: () => mocks.jobs.map((job) => ({ ...job })),
    add: (job: ModelDownloadJob) => {
      mocks.jobs.push({ ...job });
      return job;
    },
    update: (id: string, patch: Partial<ModelDownloadJob>) => {
      const index = mocks.jobs.findIndex((job) => job.id === id);
      if (index === -1) return undefined;
      // Merges, exactly like `dbOperations.updateInCollection`. This matters: a key
      // the caller deleted locally comes straight back from the stored row unless
      // the patch says otherwise.
      mocks.jobs[index] = { ...mocks.jobs[index], ...patch, id } as ModelDownloadJob;
      return mocks.jobs[index];
    },
    remove: (id: string) => {
      const index = mocks.jobs.findIndex((job) => job.id === id);
      if (index === -1) return false;
      mocks.jobs.splice(index, 1);
      return true;
    },
    replace: (items: ModelDownloadJob[]) => {
      mocks.jobs = items;
    },
  },
  settingsRepository: { get: () => ({}), update: () => undefined },
  // `modelsRootsFor` reads the models root through the app settings, so a module that mocks the
  // repositories has to provide it — the same shape the real repository returns for "no setting".
  appSettingsRepository: { get: () => undefined, update: () => undefined },
}));

/**
 * `runOllamaPull` shells out to the Ollama CLI. Spawning it for real would depend
 * on the machine, so the child is faked — which also lets a test drive the exact
 * progress output the CLI writes.
 */
const childMocks = vi.hoisted(() => ({ spawn: vi.fn() }));

vi.mock('child_process', () => ({ spawn: childMocks.spawn }));

/** A manager whose fetch never resolves, so queued jobs stay queued. */
function idleManager(configDir?: string) {
  return new ModelDownloadManager({
    fetchImpl: vi.fn(() => new Promise<never>(() => {})),
    ...(configDir === undefined ? {} : { configDir }),
    // One at a time, so a second job stays in the queue where the tests can see it.
    maxConcurrent: 1,
  });
}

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

describe('repoModelDirName', () => {
  it('takes the last path segment', () => {
    expect(repoModelDirName('Xenova/whisper-tiny')).toBe('whisper-tiny');
  });

  it('replaces anything outside the safe set', () => {
    expect(repoModelDirName('org/my model (v2)')).toBe('my_model__v2_');
  });

  it('leaves dots, dashes and underscores alone', () => {
    expect(repoModelDirName('org/a.b-c_d')).toBe('a.b-c_d');
  });
});

describe('modelsDir', () => {
  it('joins an explicit root with the modality', () => {
    expect(idleManager(join('tmp', 'cfg')).modelsDir('audio')).toBe(join('tmp', 'cfg', 'models', 'audio'));
  });
});

describe('the download job lifecycle', () => {
  beforeEach(() => {
    mocks.jobs = [];
  });

  /**
   * A manager that never starts anything, so a job stays exactly as `startDownload`
   * left it. `pump` runs synchronously inside `enqueue`, so without this the first
   * job is already `downloading` by the time `startDownload` resolves.
   */
  function queuedManager(configDir = join('tmp', 'cfg')) {
    return new ModelDownloadManager({ fetchImpl: vi.fn(), configDir, maxConcurrent: 0 });
  }

  function startRequest(overrides: Record<string, unknown> = {}) {
    return {
      source: 'huggingface',
      repoId: 'org/model',
      fileId: 'model-Q4_K_M.gguf',
      fileName: 'model-Q4_K_M.gguf',
      modality: 'text',
      size: 1000,
      ...overrides,
    } as unknown as Parameters<ModelDownloadManager['startDownload']>[0];
  }

  it('queues a text GGUF job for llama.cpp', async () => {
    const job = await queuedManager().startDownload(startRequest());

    expect(job.status).toBe('queued');
    expect(job.targetRuntime).toBe('llama-cpp');
    expect(job.bytesDone).toBe(0);
    expect(mocks.jobs).toHaveLength(1);
  });

  it('sends audio downloads to the built-in transformers.js engine', async () => {
    const job = await queuedManager().startDownload(startRequest({ modality: 'audio' }));

    expect(job.targetRuntime).toBe('transformers');
  });

  it('leaves an Ollama registry pull owned by Ollama', async () => {
    const job = await queuedManager().startDownload(startRequest({ source: 'ollama-registry' }));

    expect(job.targetRuntime).toBe('ollama');
  });

  it('emits an event as soon as the job is queued', async () => {
    const manager = queuedManager();
    const events: unknown[] = [];
    manager.on('event', (event) => events.push(event));

    await manager.startDownload(startRequest());

    expect(events).toHaveLength(1);
  });

  it('returns the existing job rather than queueing a duplicate', async () => {
    const manager = queuedManager();

    const first = await manager.startDownload(startRequest());
    const second = await manager.startDownload(startRequest());

    expect(second.id).toBe(first.id);
    expect(mocks.jobs).toHaveLength(1);
  });

  it('does not treat a finished job as a duplicate', async () => {
    const manager = queuedManager();
    const first = await manager.startDownload(startRequest());
    mocks.jobs[0]!.status = 'completed';

    const second = await manager.startDownload(startRequest());

    expect(second.id).not.toBe(first.id);
    expect(mocks.jobs).toHaveLength(2);
  });

  it('lists downloads most recently updated first', async () => {
    const manager = queuedManager();
    await manager.startDownload(startRequest({ fileId: 'a.gguf' }));
    await manager.startDownload(startRequest({ fileId: 'b.gguf' }));
    mocks.jobs[0]!.updatedAt = '2026-01-01T00:00:00.000Z';
    mocks.jobs[1]!.updatedAt = '2026-02-01T00:00:00.000Z';

    expect(manager.listDownloads().map((job) => job.fileId)).toEqual(['b.gguf', 'a.gguf']);
  });

  it('finds a job by id and returns undefined for an unknown one', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());

    expect(manager.getDownload(job.id)?.fileId).toBe('model-Q4_K_M.gguf');
    expect(manager.getDownload('nope')).toBeUndefined();
  });

  it('pauses a queued job that has no abort controller yet', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());

    expect(manager.pauseDownload(job.id)).toBe(true);
    expect(manager.getDownload(job.id)?.status).toBe('paused');
  });

  it('refuses to pause an unknown job or one that is already paused', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    manager.pauseDownload(job.id);

    expect(manager.pauseDownload(job.id)).toBe(false);
    expect(manager.pauseDownload('nope')).toBe(false);
  });

  it('re-queues a paused job', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    manager.pauseDownload(job.id);

    expect(manager.resumeDownload(job.id)).toBe(true);
    expect(manager.getDownload(job.id)?.status).toBe('queued');
  });

  it('clears the previous failure when a paused job is resumed', async () => {
    // A stale error would be rendered as though the retry had already failed.
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    mocks.jobs[0]!.status = 'paused';
    mocks.jobs[0]!.error = 'the first attempt failed';

    manager.resumeDownload(job.id);

    expect(manager.getDownload(job.id)?.error).toBeUndefined();
  });

  it('only resumes a job that is paused', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());

    expect(manager.resumeDownload(job.id)).toBe(false);
    expect(manager.resumeDownload('nope')).toBe(false);
  });

  it('cancels a queued job and zeroes its speed', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    mocks.jobs[0]!.speedBps = 400;

    expect(manager.cancelDownload(job.id)).toBe(true);
    expect(manager.getDownload(job.id)?.status).toBe('cancelled');
    expect(manager.getDownload(job.id)?.speedBps).toBe(0);
  });

  it('refuses to cancel an unknown or already-finished job', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    mocks.jobs[0]!.status = 'completed';

    expect(manager.cancelDownload(job.id)).toBe(false);
    expect(manager.cancelDownload('nope')).toBe(false);
  });

  it('forgets a finished job without deleting the file it produced', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());
    mocks.jobs[0]!.status = 'completed';
    mocks.jobs[0]!.localPath = join('models', 'text', 'model.gguf');

    expect(manager.removeDownload(job.id)).toBe(true);
    expect(manager.listDownloads()).toEqual([]);
    // The row is gone; the file on disk is not this method's business.
    expect(mocks.jobs).toEqual([]);
  });

  it('refuses to forget a job that is still in flight', async () => {
    const manager = queuedManager();
    const job = await manager.startDownload(startRequest());

    // A queued/downloading/paused job needs cancelling, not clearing.
    expect(manager.removeDownload(job.id)).toBe(false);
    expect(manager.removeDownload('nope')).toBe(false);
    expect(manager.listDownloads()).toHaveLength(1);
  });

  it('pauses the jobs a restart interrupted, so they can be resumed', async () => {
    const manager = queuedManager();
    await manager.startDownload(startRequest({ fileId: 'a.gguf' }));
    await manager.startDownload(startRequest({ fileId: 'b.gguf' }));
    mocks.jobs[0]!.status = 'downloading';
    mocks.jobs[1]!.status = 'queued';
    mocks.jobs[1]!.speedBps = 500;

    manager.resumeInterruptedDownloads();

    expect(mocks.jobs.map((job) => job.status)).toEqual(['paused', 'paused']);
    expect(mocks.jobs[1]!.speedBps).toBe(0);
  });
});

describe('local files on disk', () => {
  let dir: string;

  beforeEach(() => {
    mocks.jobs = [];
    dir = mkdtempSync(join(tmpdir(), 'lofiai-models-'));
  });

  /** Writes a file into the modality directory, creating any nested path. */
  function seed(modality: string, name: string, contents = 'x') {
    const file = join(dir, 'models', modality, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }

  it('lists files per modality with their sizes', () => {
    seed('text', 'model.gguf', 'hello');
    seed('audio', 'voice.onnx', 'abc');

    const files = idleManager(dir).listLocalFiles();

    expect(files.map((file) => `${file.modality}/${file.fileName}`).sort()).toEqual([
      'audio/voice.onnx',
      'text/model.gguf',
    ]);
    expect(files.find((file) => file.fileName === 'model.gguf')?.size).toBe(5);
  });

  it('lists files from the bundle root too, marked as bundled', () => {
    // `GET /models/local` is the filesystem view; a file the Studio ships is loadable, so leaving it out
    // would misreport what is on disk. A name in both roots is one row, and it is the user's copy.
    seed('text', 'mine.gguf');
    seed('text', 'shared.gguf');
    const bundle = mkdtempSync(join(tmpdir(), 'lofiai-mgr-bundle-'));
    // The marker is what makes a directory a bundle — without it the path is refused by design.
    writeFileSync(join(bundle, 'bundle.json'), JSON.stringify({ name: 'test', version: 1 }));
    mkdirSync(join(bundle, 'models', 'text'), { recursive: true });
    writeFileSync(join(bundle, 'models', 'text', 'shipped.gguf'), 'x');
    writeFileSync(join(bundle, 'models', 'text', 'shared.gguf'), 'x');
    const previous = process.env.LOFIAISTUDIO_BUNDLE_DIR;
    process.env.LOFIAISTUDIO_BUNDLE_DIR = bundle;

    try {
      const files = idleManager(dir).listLocalFiles();

      expect(files.map((file) => `${file.fileName}:${file.bundled}`).sort()).toEqual([
        'mine.gguf:false',
        'shared.gguf:false',
        'shipped.gguf:true',
      ]);
    } finally {
      if (previous === undefined) delete process.env.LOFIAISTUDIO_BUNDLE_DIR;
      else process.env.LOFIAISTUDIO_BUNDLE_DIR = previous;
      rmSync(bundle, { recursive: true, force: true });
    }
  });

  it('skips modalities that have no directory at all', () => {
    seed('text', 'only.gguf');

    expect(idleManager(dir).listLocalFiles()).toHaveLength(1);
  });

  it('ignores sub-directories when listing a modality', () => {
    // Audio repos are directories, but `listLocalFiles` reports *files*; the audio
    // adapter walks the tree itself.
    mkdirSync(join(dir, 'models', 'text', 'a-repo'), { recursive: true });

    expect(idleManager(dir).listLocalFiles()).toEqual([]);
  });

  it('deletes a file and reports that it was there', () => {
    seed('text', 'gone.gguf');
    const manager = idleManager(dir);

    expect(manager.deleteLocalModel('text', 'gone.gguf')).toBe(true);
    expect(manager.listLocalFiles()).toEqual([]);
  });

  it('reports false for a file that is not there', () => {
    expect(idleManager(dir).deleteLocalModel('text', 'absent.gguf')).toBe(false);
  });

  it('deletes a whole audio repo directory', () => {
    seed('audio', join('whisper-tiny', 'config.json'));

    expect(idleManager(dir).deleteLocalModel('audio', 'whisper-tiny')).toBe(true);
    expect(idleManager(dir).listLocalFiles()).toEqual([]);
  });

  it('deletes the repo directory an audio job produced, not one file from it', async () => {
    seed('audio', join('Kokoro-82M-ONNX', 'config.json'), '{}');
    seed('audio', join('Kokoro-82M-ONNX', 'onnx', 'model.onnx'), 'onnx');
    const manager = idleManager(dir);
    const job = await manager.startDownload({
      source: 'huggingface',
      repoId: 'onnx-community/Kokoro-82M-ONNX',
      fileId: 'config.json',
      fileName: 'config.json',
      modality: 'audio',
    });
    mocks.jobs[0]!.status = 'completed';

    // The job tracks one file, but the download owns the whole repo directory —
    // deleting `config.json` alone would leave the repo behind.
    expect(manager.deleteJobOutput(job.id)).toBe(true);
    expect(existsSync(join(dir, 'models', 'audio', 'Kokoro-82M-ONNX'))).toBe(false);
  });

  it('deletes the single file a text job produced', async () => {
    seed('text', 'model.gguf', 'gguf');
    const manager = idleManager(dir);
    const job = await manager.startDownload({
      source: 'huggingface',
      repoId: 'org/model',
      fileId: 'model.gguf',
      fileName: 'model.gguf',
      modality: 'text',
    });
    mocks.jobs[0]!.status = 'completed';

    expect(manager.deleteJobOutput(job.id)).toBe(true);
    expect(existsSync(join(dir, 'models', 'text', 'model.gguf'))).toBe(false);
  });

  it('refuses to delete the output of an unfinished or Ollama-owned job', async () => {
    const manager = idleManager(dir);
    const running = await manager.startDownload({
      source: 'huggingface',
      repoId: 'org/model',
      fileId: 'a.gguf',
      fileName: 'a.gguf',
      modality: 'text',
    });
    const pulled = await manager.startDownload({
      source: 'ollama-registry',
      repoId: 'llama3.2:1b',
      fileId: 'llama3.2:1b',
      fileName: 'llama3.2:1b',
      modality: 'text',
    });
    mocks.jobs[1]!.status = 'completed';

    expect(manager.deleteJobOutput(running.id)).toBe(false);
    // Ollama keeps its blobs in its own store; there is nothing of ours to remove.
    expect(manager.deleteJobOutput(pulled.id)).toBe(false);
    expect(manager.deleteJobOutput('nope')).toBe(false);
  });

  it('refuses a name that could escape the modality directory', () => {
    const manager = idleManager(dir);

    for (const name of ['../secrets.txt', 'a/b.gguf', 'a\\b.gguf', '..', '']) {
      expect(() => manager.deleteLocalModel('text', name)).toThrow('Invalid file name');
    }
  });
});

/**
 * Lets a `runJob` continuation run. The transfer loops' promises resolve inside event
 * handlers, so a job's status only changes a microtask after the event is emitted.
 */
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('the HTTP transfer loop', () => {
  let dir: string;

  beforeEach(() => {
    mocks.jobs = [];
    childMocks.spawn.mockReset();
    dir = mkdtempSync(join(tmpdir(), 'lofiai-dl-'));
  });

  /** A response whose body streams `chunks`, as `fetchImpl` must return. */
  function streamResponse(
    chunks: string[],
    init: { status?: number; headers?: Record<string, string> } = {},
  ): FetchResponseLike {
    const status = init.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => init.headers?.[name.toLowerCase()] ?? null },
      body: new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      }) as never,
      json: async () => ({}),
    };
  }

  /** Waits for a job to reach a terminal status. */
  async function settle(manager: ModelDownloadManager, id: string): Promise<ModelDownloadJob> {
    const deadline = Date.now() + 3000;
    for (;;) {
      const job = manager.getDownload(id);
      if (job && ['completed', 'error', 'cancelled', 'paused'].includes(job.status)) return job;
      if (Date.now() > deadline) throw new Error(`Job ${id} never settled (status ${job?.status})`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Starts a text download against `fetchImpl` and waits for it. */
  async function download(fetchImpl: DownloadFetch, seedExisting?: string) {
    const manager = new ModelDownloadManager({ fetchImpl, configDir: dir, maxConcurrent: 1 });
    const target = join(dir, 'models', 'text', 'model-Q4_K_M.gguf');
    if (seedExisting !== undefined) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, seedExisting);
    }
    const job = await manager.startDownload({
      source: 'huggingface',
      repoId: 'org/model',
      fileId: 'model-Q4_K_M.gguf',
      fileName: 'model-Q4_K_M.gguf',
      modality: 'text',
      size: 0,
    } as unknown as Parameters<ModelDownloadManager['startDownload']>[0]);
    return { manager, job: await settle(manager, job.id), target };
  }

  it('writes the body to disk and records where it landed', async () => {
    const { job, target } = await download(async () =>
      streamResponse(['hello ', 'world'], { headers: { 'content-length': '11' } }),
    );

    expect(job.status).toBe('completed');
    expect(job.bytesDone).toBe(11);
    expect(job.bytesTotal).toBe(11);
    expect(job.localPath).toBe(target);
    expect(readFileSync(target, 'utf8')).toBe('hello world');
  });

  it('resumes from the bytes already on disk', async () => {
    // A partial file means the request must carry a Range header, and the new bytes
    // must be appended rather than replacing what is already there.
    let rangeHeader: string | undefined;
    const { job } = await download(async (_url, init) => {
      rangeHeader = init?.headers?.Range;
      return streamResponse([' rest'], { status: 206, headers: { 'content-length': '5' } });
    }, 'downloaded');

    expect(rangeHeader).toBe('bytes=10-');
    expect(job.status).toBe('completed');
    expect(job.bytesDone).toBe(15);
    expect(readFileSync(join(dir, 'models', 'text', 'model-Q4_K_M.gguf'), 'utf8')).toBe('downloaded rest');
  });

  it('starts over when the server ignores the Range request', async () => {
    // A 200 to a Range request means the whole body is coming, so the partial file
    // has to be discarded rather than appended to.
    const { target } = await download(
      async () => streamResponse(['fresh'], { status: 200, headers: { 'content-length': '5' } }),
      'stale',
    );

    expect(readFileSync(target, 'utf8')).toBe('fresh');
  });

  it('explains a gated repo rather than reporting a bare status', async () => {
    const { job } = await download(async () => streamResponse([], { status: 401 }));

    expect(job.status).toBe('error');
    expect(job.error).toContain('may be gated');
    expect(job.error).toContain('huggingface.token');
  });

  it('reports any other failing status plainly', async () => {
    const { job } = await download(async () => streamResponse([], { status: 500 }));

    expect(job.status).toBe('error');
    expect(job.error).toBe('Download failed: HTTP 500');
  });

  it('fails rather than hanging when the body is empty', async () => {
    const { job } = await download(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: null,
      json: async () => ({}),
    }));

    expect(job.status).toBe('error');
    expect(job.error).toContain('empty response body');
  });

  it('deletes the partial file when the download is cancelled', async () => {
    const target = join(dir, 'models', 'text', 'model-Q4_K_M.gguf');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, 'half a model');

    // Never resolves, and rejects on abort exactly as the real fetch does — a fetch
    // that ignored its signal would leave the job stuck in `downloading` forever and
    // the cancellation path would never run.
    const manager = new ModelDownloadManager({
      fetchImpl: (_url, init) =>
        new Promise<never>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')));
        }),
      configDir: dir,
      maxConcurrent: 1,
    });
    const job = await manager.startDownload({
      source: 'huggingface',
      repoId: 'org/model',
      fileId: 'model-Q4_K_M.gguf',
      fileName: 'model-Q4_K_M.gguf',
      modality: 'text',
      size: 0,
    } as unknown as Parameters<ModelDownloadManager['startDownload']>[0]);

    manager.cancelDownload(job.id);
    await expect(settle(manager, job.id)).resolves.toMatchObject({ status: 'cancelled' });
    expect(existsSync(target)).toBe(false);
  });
});

describe('the Ollama pull loop', () => {
  let dir: string;

  beforeEach(() => {
    mocks.jobs = [];
    childMocks.spawn.mockReset();
    dir = mkdtempSync(join(tmpdir(), 'lofiai-pull-'));
  });

  /** A fake `ChildProcess` whose streams a test can write progress into. */
  function fakeChild() {
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: ReturnType<typeof vi.fn>;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = vi.fn();
    return child;
  }

  /** Starts an Ollama pull against a fake CLI and hands back the pieces. */
  async function pull() {
    const child = fakeChild();
    childMocks.spawn.mockReturnValue(child);
    const manager = new ModelDownloadManager({
      fetchImpl: vi.fn(),
      configDir: dir,
      maxConcurrent: 1,
    });
    const job = await manager.startDownload({
      source: 'ollama-registry',
      repoId: 'qwen2.5:7b',
      fileName: 'qwen2.5:7b',
      modality: 'text',
      size: 0,
    } as unknown as Parameters<ModelDownloadManager['startDownload']>[0]);
    return { manager, job, child };
  }

  it('completes when the CLI exits cleanly', async () => {
    const { job, child } = await pull();

    child.emit('close', 0);
    await flush();
    expect(job.status).toBe('completed');
    expect(childMocks.spawn).toHaveBeenCalledWith('ollama', ['pull', 'qwen2.5:7b'], { shell: true });
  });

  it('surfaces the CLI exit code, and the likely cause', async () => {
    const { job, child } = await pull();

    child.emit('close', 1);
    await flush();
    expect(job.status).toBe('error');
    expect(job.error).toContain('exited with code 1');
    expect(job.error).toContain('PATH');
  });

  it('reports a CLI that could not be started at all', async () => {
    const { job, child } = await pull();

    child.emit('error', new Error('spawn ollama ENOENT'));
    await flush();
    expect(job.status).toBe('error');
    expect(job.error).toContain('Failed to run "ollama pull"');
    expect(job.error).toContain('ENOENT');
  });

  it('turns the CLI size line into bytes and a percentage', async () => {
    const { job, child } = await pull();

    child.stdout?.emit('data', Buffer.from('pulling manifest\n1.5 GB / 4.0 GB  ▕████▏  37%\n'));
    // `1.5 GB` is binary (1024^3), not decimal.
    expect(job.bytesDone).toBe(1.5 * 1024 ** 3);
    expect(job.bytesTotal).toBe(4 * 1024 ** 3);
    expect(job.progressPercent).toBeCloseTo(37.5, 5);
  });

  it('falls back to a bare percentage when no sizes are given', async () => {
    const { job, child } = await pull();

    child.stderr?.emit('data', Buffer.from('verifying sha256 digest 82%\n'));
    expect(job.progressPercent).toBe(82);
  });

  it('joins a line split across two chunks instead of parsing each half', async () => {
    const { job, child } = await pull();

    // The CLI writes progress with \r and the chunk boundary can land mid-number.
    child.stdout?.emit('data', Buffer.from('1.5 GB / 4.0 G'));
    child.stdout?.emit('data', Buffer.from('B  ▕████▏  37%\n'));

    expect(job.bytesTotal).toBe(4 * 1024 ** 3);
    expect(job.progressPercent).toBeCloseTo(37.5, 5);
  });

  it('kills the CLI when the job is paused', async () => {
    const { manager, job, child } = await pull();

    manager.pauseDownload(job.id);
    expect(child.kill).toHaveBeenCalled();
  });
});
