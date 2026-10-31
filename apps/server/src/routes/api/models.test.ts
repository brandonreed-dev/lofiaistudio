import express from 'express';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Model } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the model management routes.
 *
 * It was at 33.8% — 130 uncovered lines, most of it delegation. The download manager
 * behind it is already at 100%, so it is stubbed here and what is covered is the route
 * layer: the runtime lookup, the query-parameter handling, and the `GET /:modality`
 * filter.
 *
 * `models.ts` carries a load-bearing comment about route ordering — `/:modality` must be
 * registered *after* the literal `/catalog`, `/repo-files`, `/downloads` and `/local`
 * paths or it shadows them. That is a property no type-checker can see, so one test per
 * literal path proves the ordering survived.
 */
const managerMocks = vi.hoisted(() => ({
  searchCatalog: vi.fn(),
  getRepoFiles: vi.fn(),
  listDownloads: vi.fn(),
  startDownload: vi.fn(),
  pauseDownload: vi.fn(),
  resumeDownload: vi.fn(),
  cancelDownload: vi.fn(),
  removeDownload: vi.fn(),
  deleteJobOutput: vi.fn(),
  listLocalFiles: vi.fn(),
  hasLocalModel: vi.fn(),
  deleteLocalModel: vi.fn(),
}));

vi.mock('../../services/modelDownloadManager.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/modelDownloadManager.js')>();
  return { ...actual, modelDownloadManager: managerMocks };
});

let createModelsRouter: typeof import('./models.js').createModelsRouter;
let repos: typeof import('../../services/repositories/index.js');
let root: string;

/** A text model, as an adapter would report it. */
function textModel(id: string): Model {
  return { id, name: id, modality: 'text', status: 'loaded', runtime: 'ollama' } as Model;
}

/** An adapter stub claiming one modality. */
function adapter(type: string, modalities: string[], models: Model[] = []) {
  return {
    type,
    endpoint: `http://${type}.test`,
    isConnected: () => true,
    getSupportedModalities: () => modalities,
    getModels: async () => models,
    loadModel: async () => true,
    unloadModel: async () => true,
  };
}

/** Registry stub: `get` by type, `getAll` for the modality listing. */
function registry(adapters: unknown[]) {
  return {
    get: (type: string) => adapters.find((entry) => (entry as { type: string }).type === type),
    getAll: () => adapters,
  };
}

function app(adapters: unknown[]): Express {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/models', createModelsRouter({ adapterRegistry: registry(adapters) as never }));
  return instance;
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-models-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createModelsRouter } = await import('./models.js'));
  repos = await import('../../services/repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/**
 * Resets every manager stub between tests.
 *
 * Without this the call counts accumulate, and `not.toHaveBeenCalled()` assertions pass
 * or fail based on which test ran before them rather than on what they exercise.
 */
beforeEach(() => {
  for (const stub of Object.values(managerMocks)) stub.mockReset();
});

describe('loading and unloading a model', () => {
  it('loads on the named runtime and reports the result', async () => {
    const res = await apiRequest(app([adapter('ollama', ['text'])]))
      .post('/api/models/ollama/qwen/load')
      .expect(200);

    expect(res.body.data).toBe(true);
  });

  it('decodes a model id that was percent-encoded', async () => {
    // Model ids are filenames (`Qwen2.5-0.5B.gguf`) and can arrive encoded.
    const spy = vi.fn(async () => true);
    const ollama = { ...adapter('ollama', ['text']), loadModel: spy };

    await apiRequest(app([ollama]))
      .post('/api/models/ollama/qwen%202.5.gguf/load')
      .expect(200);

    expect(spy).toHaveBeenCalledWith('qwen 2.5.gguf');
  });

  it('404s a runtime that is not registered', async () => {
    const res = await apiRequest(app([adapter('ollama', ['text'])]))
      .post('/api/models/vllm/x/load')
      .expect(404);

    expect(res.body.error).toBe('Unknown runtime: vllm');
  });

  it('unloads on the named runtime', async () => {
    const spy = vi.fn(async () => false);
    const ollama = { ...adapter('ollama', ['text']), unloadModel: spy };

    const res = await apiRequest(app([ollama]))
      .post('/api/models/ollama/qwen/unload')
      .expect(200);

    // A runtime that declines is still a successful request -- the body carries the
    // answer rather than the status.
    expect(res.body.data).toBe(false);
    expect(spy).toHaveBeenCalledWith('qwen');
  });

  it('404s an unload for a runtime that is not registered', async () => {
    const res = await apiRequest(app([])).post('/api/models/vllm/x/unload').expect(404);

    expect(res.body.error).toBe('Unknown runtime: vllm');
  });

  it('reports a throwing adapter as a 500', async () => {
    const ollama = {
      ...adapter('ollama', ['text']),
      loadModel: async () => {
        throw new Error('runtime offline');
      },
    };

    const res = await apiRequest(app([ollama]))
      .post('/api/models/ollama/qwen/load')
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'runtime offline' });
  });
});

describe('GET /api/models/catalog', () => {
  it('searches with the given query and modality', async () => {
    managerMocks.searchCatalog.mockResolvedValue([{ id: 'org/model' }]);

    const res = await apiRequest(app([])).get('/api/models/catalog?query=qwen&modality=text').expect(200);

    expect(res.body.data).toEqual([{ id: 'org/model' }]);
    expect(managerMocks.searchCatalog).toHaveBeenCalledWith('qwen', 'text');
  });

  it('treats modality=all as "no modality filter"', async () => {
    managerMocks.searchCatalog.mockResolvedValue([]);

    await apiRequest(app([])).get('/api/models/catalog?query=qwen&modality=all').expect(200);

    // `undefined` rather than the string 'all', which is not a Modality.
    expect(managerMocks.searchCatalog).toHaveBeenCalledWith('qwen', undefined);
  });

  it('defaults a missing query to an empty string and a missing modality to all', async () => {
    managerMocks.searchCatalog.mockResolvedValue([]);

    await apiRequest(app([])).get('/api/models/catalog').expect(200);

    expect(managerMocks.searchCatalog).toHaveBeenCalledWith('', undefined);
  });

  it('reports a failing search as a 500', async () => {
    managerMocks.searchCatalog.mockRejectedValue(new Error('hub unavailable'));

    const res = await apiRequest(app([])).get('/api/models/catalog?query=x').expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'hub unavailable' });
  });
});

describe('GET /api/models/repo-files', () => {
  it('lists the weight files in a repo', async () => {
    managerMocks.getRepoFiles.mockResolvedValue([{ id: 'model.gguf' }]);

    const res = await apiRequest(app([])).get('/api/models/repo-files?repoId=org/model&modality=text').expect(200);

    expect(res.body.data).toEqual([{ id: 'model.gguf' }]);
    expect(managerMocks.getRepoFiles).toHaveBeenCalledWith('org/model', 'text');
  });

  it('400s a request with no repoId', async () => {
    // Without a repo there is nothing to list, and an empty string would otherwise
    // reach the Hub as a request for every repository.
    const res = await apiRequest(app([])).get('/api/models/repo-files').expect(400);

    expect(res.body.error).toBe('repoId query parameter is required');
    expect(managerMocks.getRepoFiles).not.toHaveBeenCalled();
  });

  it('treats modality=all as "no modality filter"', async () => {
    managerMocks.getRepoFiles.mockResolvedValue([]);

    await apiRequest(app([])).get('/api/models/repo-files?repoId=org/model&modality=all').expect(200);

    expect(managerMocks.getRepoFiles).toHaveBeenCalledWith('org/model', undefined);
  });
});

describe('download jobs', () => {
  it('lists them', async () => {
    managerMocks.listDownloads.mockReturnValue([{ id: 'job-1' }]);

    const res = await apiRequest(app([])).get('/api/models/downloads').expect(200);

    expect(res.body.data).toEqual([{ id: 'job-1' }]);
  });

  it('starts one and records an activity event', async () => {
    managerMocks.startDownload.mockResolvedValue({ id: 'job-1' });

    const res = await apiRequest(app([]))
      .post('/api/models/downloads')
      .send({
        source: 'huggingface',
        repoId: 'org/model',
        fileId: 'model.gguf',
        fileName: 'model.gguf',
        modality: 'text',
      })
      .expect(201);

    expect(res.body.data).toEqual({ id: 'job-1' });
    const event = repos.activityRepository
      .list()
      .filter((entry) => entry.entityId === 'job-1')
      .at(-1);
    expect(event).toMatchObject({
      type: 'models.download.started',
      tone: 'purple',
      entityType: 'downloads',
      message: 'model.gguf (org/model) is downloading.',
    });
  });

  it('passes an optional size through but omits it when absent', async () => {
    managerMocks.startDownload.mockResolvedValue({ id: 'job-2' });
    const base = { source: 'huggingface', repoId: 'o/m', fileId: 'f', fileName: 'f', modality: 'text' };

    await apiRequest(app([]))
      .post('/api/models/downloads')
      .send({ ...base, size: 123 })
      .expect(201);
    await apiRequest(app([])).post('/api/models/downloads').send(base).expect(201);

    expect(managerMocks.startDownload).toHaveBeenNthCalledWith(1, expect.objectContaining({ size: 123 }));
    // `defined` keeps the key out entirely rather than sending `size: undefined`.
    expect(managerMocks.startDownload).toHaveBeenNthCalledWith(
      2,
      expect.not.objectContaining({ size: expect.anything() }),
    );
  });

  it('400s a request missing any required field', async () => {
    const res = await apiRequest(app([]))
      .post('/api/models/downloads')
      .send({ source: 'huggingface', repoId: 'org/model' })
      .expect(400);

    expect(res.body.error).toBe('source, repoId, fileId, fileName and modality are required');
    expect(managerMocks.startDownload).not.toHaveBeenCalled();
  });

  it('answers 200 when a job is paused, resumed or cancelled', async () => {
    managerMocks.pauseDownload.mockReturnValue(true);
    managerMocks.resumeDownload.mockReturnValue(true);
    managerMocks.cancelDownload.mockReturnValue(true);

    await apiRequest(app([])).post('/api/models/downloads/job-1/pause').send({}).expect(200);
    await apiRequest(app([])).post('/api/models/downloads/job-1/resume').send({}).expect(200);
    await apiRequest(app([])).post('/api/models/downloads/job-1/cancel').send({}).expect(200);
  });

  it('answers 409 when the job cannot take the action', async () => {
    // A pause on a finished job is a conflict, not a server error -- the request was
    // valid, the job just is not in a state to accept it.
    managerMocks.pauseDownload.mockReturnValue(false);
    managerMocks.resumeDownload.mockReturnValue(false);
    managerMocks.cancelDownload.mockReturnValue(false);

    const paused = await apiRequest(app([])).post('/api/models/downloads/job-1/pause').send({}).expect(409);
    await apiRequest(app([])).post('/api/models/downloads/job-1/resume').send({}).expect(409);
    await apiRequest(app([])).post('/api/models/downloads/job-1/cancel').send({}).expect(409);

    expect(paused.body.data).toBe(false);
  });

  it('forgets a finished job’s row without deleting the file', async () => {
    managerMocks.removeDownload.mockReturnValue(true);

    const res = await apiRequest(app([])).delete('/api/models/downloads/job-1').expect(200);

    expect(res.body.data).toBe(true);
    expect(managerMocks.removeDownload).toHaveBeenCalledWith('job-1');
    // Clearing the list must never delete weights -- that is the /local route.
    expect(managerMocks.deleteLocalModel).not.toHaveBeenCalled();
  });

  it('answers 409 when the job is still in flight', async () => {
    managerMocks.removeDownload.mockReturnValue(false);

    const res = await apiRequest(app([])).delete('/api/models/downloads/job-1').expect(409);

    expect(res.body.data).toBe(false);
  });

  it('deletes what a finished job put on disk', async () => {
    managerMocks.deleteJobOutput.mockReturnValue(true);

    const res = await apiRequest(app([])).delete('/api/models/downloads/job-1/file').expect(200);

    expect(res.body.data).toBe(true);
    expect(managerMocks.deleteJobOutput).toHaveBeenCalledWith('job-1');
    // The manager resolves the target (an audio download owns a repo *directory*),
    // so the route must not hand it a single file name.
    expect(managerMocks.deleteLocalModel).not.toHaveBeenCalled();
  });

  it('answers 409 when a job owns nothing to delete', async () => {
    // An Ollama pull, or a job that has not finished: there is no output of ours.
    managerMocks.deleteJobOutput.mockReturnValue(false);

    const res = await apiRequest(app([])).delete('/api/models/downloads/job-1/file').expect(409);

    expect(res.body.data).toBe(false);
  });
});

describe('downloaded model files', () => {
  it('lists what is on disk', async () => {
    managerMocks.listLocalFiles.mockReturnValue([{ fileName: 'model.gguf' }]);

    const res = await apiRequest(app([])).get('/api/models/local').expect(200);

    expect(res.body.data).toEqual([{ fileName: 'model.gguf' }]);
  });

  it('deletes a file and records an activity event', async () => {
    managerMocks.hasLocalModel.mockReturnValue(true);
    managerMocks.deleteLocalModel.mockReturnValue(true);

    const res = await apiRequest(app([])).delete('/api/models/local/text/model.gguf').expect(200);

    expect(res.body.data).toBe(true);
    expect(managerMocks.deleteLocalModel).toHaveBeenCalledWith('text', 'model.gguf');
    const event = repos.activityRepository
      .list()
      .filter((entry) => entry.type === 'models.download.deleted')
      .at(-1);
    expect(event).toMatchObject({
      tone: 'amber',
      entityType: 'downloads',
      message: 'model.gguf was removed from disk.',
    });
  });

  it('404s a file that is not there', async () => {
    managerMocks.hasLocalModel.mockReturnValue(true);
    managerMocks.deleteLocalModel.mockReturnValue(false);

    const res = await apiRequest(app([])).delete('/api/models/local/text/absent.gguf').expect(404);

    expect(res.body.error).toBe('File not found');
  });

  it('refuses to delete a model that ships with the Studio', async () => {
    // The delete only reaches the user's models root, so without this the answer would be
    // "File not found" for a model the panel had just listed.
    const bundle = mkdtempSync(join(tmpdir(), 'lofiai-models-bundle-'));
    writeFileSync(join(bundle, 'bundle.json'), JSON.stringify({ name: 'test', version: 1 }));
    mkdirSync(join(bundle, 'models', 'text'), { recursive: true });
    writeFileSync(join(bundle, 'models', 'text', 'bundled.gguf'), 'GGUF');
    const previous = process.env.LOFIAISTUDIO_BUNDLE_DIR;
    process.env.LOFIAISTUDIO_BUNDLE_DIR = bundle;

    try {
      const res = await apiRequest(app([])).delete('/api/models/local/text/bundled.gguf').expect(409);

      expect(res.body.error).toContain('ships with the Studio');
      expect(managerMocks.deleteLocalModel).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.LOFIAISTUDIO_BUNDLE_DIR;
      else process.env.LOFIAISTUDIO_BUNDLE_DIR = previous;
      rmSync(bundle, { recursive: true, force: true });
    }
  });

  it("deletes the user's own copy even when the bundle ships a name of the same name", async () => {
    // The bug this pins: the guard used to consult the bundle *first*, so a name the panel listed
    // from the user's root became undeletable as soon as the bundle happened to ship the same file.
    // `GET /local` lists the user's root only, so a listed row is theirs.
    const bundle = mkdtempSync(join(tmpdir(), 'lofiai-models-shadow-'));
    writeFileSync(join(bundle, 'bundle.json'), JSON.stringify({ name: 'test', version: 1 }));
    mkdirSync(join(bundle, 'models', 'text'), { recursive: true });
    writeFileSync(join(bundle, 'models', 'text', 'shared.gguf'), 'BUNDLED');
    const previous = process.env.LOFIAISTUDIO_BUNDLE_DIR;
    process.env.LOFIAISTUDIO_BUNDLE_DIR = bundle;
    managerMocks.hasLocalModel.mockReturnValue(true);
    managerMocks.deleteLocalModel.mockReturnValue(true);

    try {
      const res = await apiRequest(app([])).delete('/api/models/local/text/shared.gguf').expect(200);

      expect(res.body.data).toBe(true);
      expect(managerMocks.deleteLocalModel).toHaveBeenCalledWith('text', 'shared.gguf');
    } finally {
      if (previous === undefined) delete process.env.LOFIAISTUDIO_BUNDLE_DIR;
      else process.env.LOFIAISTUDIO_BUNDLE_DIR = previous;
      rmSync(bundle, { recursive: true, force: true });
    }
  });

  it('404s a file that exists in neither root', async () => {
    managerMocks.hasLocalModel.mockReturnValue(false);

    const res = await apiRequest(app([])).delete('/api/models/local/text/nowhere.gguf').expect(404);

    expect(res.body.error).toBe('File not found');
    expect(managerMocks.deleteLocalModel).not.toHaveBeenCalled();
  });

  it('400s when the filesystem refuses the delete', async () => {
    // A permission error or a vanished directory: the caller's request was well formed, but the
    // action could not be carried out, and it is not a server fault.
    managerMocks.hasLocalModel.mockReturnValue(true);
    managerMocks.deleteLocalModel.mockImplementation(() => {
      throw new Error('EACCES: permission denied');
    });

    const res = await apiRequest(app([])).delete('/api/models/local/text/locked.gguf').expect(400);

    expect(res.body.error).toContain('EACCES');
  });

  it('400s rather than 500s when the file name could escape its directory', async () => {
    // The route asks `isSafeModelFileName` before it looks at any root, so a traversal attempt never
    // reaches a filesystem check -- and `deleteLocalModel` keeps its own guard for its other callers.
    const res = await apiRequest(app([])).delete('/api/models/local/text/..%2Fsecrets.txt').expect(400);

    expect(res.body).toMatchObject({ success: false, error: 'Invalid file name' });
    expect(managerMocks.hasLocalModel).not.toHaveBeenCalled();
    expect(managerMocks.deleteLocalModel).not.toHaveBeenCalled();
  });
});

describe('GET /api/models/:modality', () => {
  const OLLAMA = adapter(
    'ollama',
    ['text'],
    [textModel('gemma3'), { ...textModel('flux'), modality: 'image' } as Model],
  );
  const COMFY = adapter('comfyui', ['image'], [{ ...textModel('sdxl'), modality: 'image' } as Model]);

  it('collects models of the modality from every adapter that serves it', async () => {
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/image')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['sdxl']);
  });

  it('filters out models of another modality from a multi-modality adapter', async () => {
    // An adapter can report more than the requested modality; the route filters on each
    // model rather than trusting the adapter's list wholesale.
    const res = await apiRequest(app([OLLAMA]))
      .get('/api/models/text')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['gemma3']);
  });

  it('skips adapters that do not serve the modality at all', async () => {
    // Without the `getSupportedModalities` guard this would still ask ComfyUI for text
    // models, which is a slow round trip for nothing.
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/text')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['gemma3']);
  });

  it('scopes to one provider when asked', async () => {
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/image?provider=comfyui')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['sdxl']);
  });

  it('accepts the legacy `runtime` alias for the same filter', async () => {
    // Several callers already send `runtime`; both spellings have to work.
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/image?runtime=comfyui')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['sdxl']);
  });

  it('prefers `provider` when both are sent', async () => {
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/image?provider=comfyui&runtime=ollama')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['sdxl']);
  });

  it('returns an empty list for a provider that serves no such modality', async () => {
    const res = await apiRequest(app([OLLAMA, COMFY]))
      .get('/api/models/image?provider=ollama')
      .expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('skips a runtime that cannot list its models, instead of emptying the list', async () => {
    // This used to be a 500, and that expectation was the bug: a configured-but-offline
    // OpenAI-compatible server (whose `getModels()` fetches over HTTP) took the whole read down, so
    // every picker in the app showed *no text models* while they were sitting on disk. The list now
    // answers with what it could reach; the runtime's own status says why.
    const offline = {
      ...adapter('openai-compatible', ['text']),
      getModels: async () => {
        throw new Error('fetch failed');
      },
    };

    const res = await apiRequest(app([OLLAMA, offline]))
      .get('/api/models/text')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['gemma3']);
  });

  it('copes with a runtime that throws something that is not an Error', async () => {
    // A rejected non-Error (a string from a native callback, for instance) must not turn the warning into a
    // second failure while the route is already handling one.
    const odd = {
      ...adapter('openai-compatible', ['text']),
      getModels: async () => {
        throw 'offline';
      },
    };

    const res = await apiRequest(app([OLLAMA, odd]))
      .get('/api/models/text')
      .expect(200);

    expect((res.body.data as Model[]).map((model) => model.id)).toEqual(['gemma3']);
  });

  it('still answers when every runtime that serves the modality is down', async () => {
    // An empty list rather than an error: "nothing answered" is a state the panels can explain with
    // `GET /api/runtimes`, and an error here blanks the Models page instead.
    const broken = {
      ...adapter('ollama', ['text']),
      getModels: async () => {
        throw new Error('runtime offline');
      },
    };

    const res = await apiRequest(app([broken]))
      .get('/api/models/text')
      .expect(200);

    expect(res.body.data).toEqual([]);
  });
});

describe('route ordering', () => {
  it('does not let /:modality shadow the literal paths', async () => {
    // The file carries a load-bearing comment: `/:modality` is registered *after*
    // /catalog, /repo-files, /downloads and /local, or Express matches it first and the
    // literal routes become unreachable. That is invisible to the type-checker, so each
    // one is asserted here.
    managerMocks.searchCatalog.mockResolvedValue([]);
    managerMocks.getRepoFiles.mockResolvedValue([]);
    managerMocks.listDownloads.mockReturnValue([]);
    managerMocks.listLocalFiles.mockReturnValue([]);

    await apiRequest(app([])).get('/api/models/catalog').expect(200);
    await apiRequest(app([])).get('/api/models/repo-files?repoId=o/m').expect(200);
    await apiRequest(app([])).get('/api/models/downloads').expect(200);
    await apiRequest(app([])).get('/api/models/local').expect(200);

    // Each reached its own handler rather than falling through to the modality route.
    expect(managerMocks.searchCatalog).toHaveBeenCalled();
    expect(managerMocks.getRepoFiles).toHaveBeenCalled();
    expect(managerMocks.listDownloads).toHaveBeenCalled();
    expect(managerMocks.listLocalFiles).toHaveBeenCalled();
  });
});

describe('model route failure paths', () => {
  it('reports a throwing unload as a 500', async () => {
    const ollama = {
      ...adapter('ollama', ['text']),
      unloadModel: async () => {
        throw new Error('runtime offline');
      },
    };

    const res = await apiRequest(app([ollama]))
      .post('/api/models/ollama/qwen/unload')
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'runtime offline' });
  });

  it('reports a failing repo-files lookup as a 500', async () => {
    managerMocks.getRepoFiles.mockRejectedValue(new Error('hub unavailable'));

    const res = await apiRequest(app([])).get('/api/models/repo-files?repoId=org/model').expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'hub unavailable' });
  });

  it('reports a failing download start as a 500', async () => {
    managerMocks.startDownload.mockRejectedValue(new Error('disk full'));

    const res = await apiRequest(app([]))
      .post('/api/models/downloads')
      .send({ source: 'huggingface', repoId: 'o/m', fileId: 'f', fileName: 'f', modality: 'text' })
      .expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'disk full' });
  });
});
