import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { UnslothAdapter } from './unsloth.js';

/**
 * The Unsloth adapter's management, video and audio surfaces.
 *
 * `unsloth.test.ts` covers the chat/completion path, the four-modality listing, image
 * generation and the happy STT/TTS paths. It sat at 62/70 overall, and the uncovered half was
 * everything *around* those: `loadModel`/`unloadModel`, `disconnect`, the legacy
 * status-endpoint fallbacks for video and audio models, the whole video job (start → poll →
 * archive), the audio payload normaliser, and the error-message helper.
 *
 * Split out rather than appended, following `llamaCpp.load.test.ts`: one file per slice of a
 * large adapter, so a failure names the surface it belongs to.
 *
 * Unsloth is managed by its own desktop app, which is why `loadModel` does nothing for a text
 * or audio model — they are resident — and posts to a load route for a diffusion one.
 *
 * Four arms stay uncovered, each unreachable by construction rather than untested:
 *
 * - `(owner ?? '')` in both name helpers — `String.split` always yields at least one element, so
 *   `owner` is never `undefined`;
 * - `lines.pop() ?? ''` in the SSE reader — `split` always yields at least one element, so the
 *   `pop` cannot be `undefined`;
 * - `if (!videoFile) throw` in `generateVideo` — the url list has exactly one entry and
 *   `persistOutputs` answers one entry per input (a failed download keeps the original URL), so
 *   the guard cannot fire.
 */

/** A real JSON `Response`, as the adapter's `fetch` sees it. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * One route: exact pathname match, so `/video/generate` cannot swallow `/generate-progress`.
 *
 * A `Response` is cloned per call on purpose — `getModels` fetches `/v1/models` three times
 * concurrently (text, video and audio each read it), and a body can only be read once, so a
 * shared instance would answer the first caller and throw for the rest.
 */
type Route = (url: string, init?: RequestInit) => Response | undefined;

function at(path: string, respond: Response | ((url: string, init?: RequestInit) => Response)): Route {
  const build = typeof respond === 'function' ? respond : () => respond.clone();
  return (url, init) => (new URL(url).pathname === path ? build(url, init) : undefined);
}

/** Status endpoints in their "nothing resident" shape. */
function idleStatus(overrides: { image?: unknown; video?: unknown; stt?: unknown } = {}): Route[] {
  return [
    at('/api/inference/images/status', jsonResponse(overrides.image ?? { loaded: false })),
    at('/api/inference/video/status', jsonResponse(overrides.video ?? { loaded: false })),
    at(
      '/api/inference/audio/stt/status',
      jsonResponse(overrides.stt ?? { available: true, loaded_model: null, default_model: 'whisper-large-v3' }),
    ),
  ];
}

/** Install a `fetch` that answers from `routes` and records every call. */
function stubFetch(routes: Route[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    for (const route of routes) {
      const response = route(url, init);
      if (response) return response;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return {
    mock,
    calls,
    /** Every call whose pathname is `path`. */
    to: (path: string) => calls.filter((call) => new URL(call.url).pathname === path),
    /** The JSON body of the `index`th call to `path`. */
    bodyTo: (path: string, index = 0) => {
      const matches = calls.filter((entry) => new URL(entry.url).pathname === path);
      return JSON.parse(String(matches[index]?.init?.body)) as Record<string, unknown>;
    },
  };
}

describe('UnslothAdapter — management and the video job', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-unsloth-mgmt-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  });

  afterEach(() => {
    if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
    rmSync(root, { recursive: true, force: true });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('connect and disconnect', () => {
    it('connects and refreshes the model list', async () => {
      const fetch = stubFetch([
        at('/v1/models', jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B', owned_by: 'unsloth' }] })),
        ...idleStatus(),
      ]);
      const adapter = new UnslothAdapter();

      await expect(adapter.connect()).resolves.toBe(true);

      expect(adapter.isConnected()).toBe(true);
      // Connecting reads the list, so the panel has something to show immediately.
      expect(fetch.to('/v1/models').length).toBeGreaterThanOrEqual(1);
      expect((await adapter.getModels()).map((model) => model.id)).toContain('unsloth/Qwen3-4B');
    });

    it('reports a refused connection and a dead server as offline', async () => {
      stubFetch([at('/v1/models', jsonResponse({ error: 'nope' }, 500))]);
      const adapter = new UnslothAdapter();
      await expect(adapter.connect()).resolves.toBe(false);
      expect(adapter.isConnected()).toBe(false);

      vi.unstubAllGlobals();
      stubFetch([
        () => {
          throw new Error('ECONNREFUSED');
        },
      ]);
      const unreachable = new UnslothAdapter();
      await expect(unreachable.connect()).resolves.toBe(false);
      expect(unreachable.isConnected()).toBe(false);
    });

    it('forgets the connection and the cached models on disconnect', async () => {
      stubFetch([at('/v1/models', jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B' }] })), ...idleStatus()]);
      const adapter = new UnslothAdapter();
      await adapter.connect();
      expect(adapter.isConnected()).toBe(true);

      await adapter.disconnect();

      expect(adapter.isConnected()).toBe(false);
      // `_models` is the adapter's own cache and has no public reader, so the assertion reads
      // it directly — dropping it is the point of `disconnect`, and a stale list is what a
      // disconnected panel must not show.
      expect((adapter as unknown as { _models: unknown[] })._models).toEqual([]);
    });
  });

  describe('loading and unloading', () => {
    /** A route table with the given diffusion models resident. */
    function resident(image?: unknown, video?: unknown) {
      return [
        at('/v1/models', jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B' }] })),
        ...idleStatus({
          ...(image === undefined ? {} : { image }),
          ...(video === undefined ? {} : { video }),
        }),
      ];
    }

    const RESIDENT_IMAGE = {
      loaded: true,
      repo_id: 'unsloth/Qwen-Image-2.1-GGUF',
      gguf_filename: 'qwen-image-2.1-Q4_K_M.gguf',
      device: 'cuda',
    };

    it('posts to the app’s own image load route, with the GGUF filename', async () => {
      const fetch = stubFetch([
        ...resident(RESIDENT_IMAGE),
        at('/api/inference/images/load', jsonResponse({ status: 'ok' })),
      ]);
      const adapter = new UnslothAdapter();
      const states: Array<{ state?: string }> = [];
      adapter.onModelStatus((event) => states.push(event));

      await expect(adapter.loadModel('unsloth/Qwen-Image-2.1-GGUF')).resolves.toBe(true);

      // GGUF vs pipeline is auto-detected server-side, so the filename rides along.
      expect(fetch.bodyTo('/api/inference/images/load')).toEqual({
        model_path: 'unsloth/Qwen-Image-2.1-GGUF',
        gguf_filename: 'qwen-image-2.1-Q4_K_M.gguf',
      });
      // The panel sees the transition rather than a spinner over a promise.
      expect(states.map((event) => event.state)).toEqual(['loading', 'loaded']);
    });

    it('posts to the video load route for a video model', async () => {
      const fetch = stubFetch([
        ...resident(undefined, { loaded: true, repo_id: 'unsloth/Wan2.2-T2V', device: 'cuda' }),
        at('/api/inference/video/load', jsonResponse({ status: 'ok' })),
      ]);
      const adapter = new UnslothAdapter();

      await expect(adapter.loadModel('unsloth/Wan2.2-T2V')).resolves.toBe(true);

      // No GGUF filename on this status, so only the path is sent.
      expect(fetch.bodyTo('/api/inference/video/load')).toEqual({ model_path: 'unsloth/Wan2.2-T2V' });
    });

    it('treats a resident text or audio model as already loaded', async () => {
      const fetch = stubFetch([
        // The catalog route is the one that matters here, so it comes before the shared set.
        at(
          '/v1/models',
          jsonResponse({
            data: [
              { id: 'unsloth/Qwen3-4B' },
              { id: 'qwen3-asr-0.6b', task: 'automatic-speech-recognition', loaded: true },
            ],
          }),
        ),
        ...idleStatus({ image: RESIDENT_IMAGE }),
      ]);
      const adapter = new UnslothAdapter();

      // Unsloth manages those itself: there is nothing for this adapter to do.
      await expect(adapter.loadModel('unsloth/Qwen3-4B')).resolves.toBe(true);
      await expect(adapter.loadModel('qwen3-asr-0.6b')).resolves.toBe(true);

      expect(fetch.calls.some((call) => call.url.includes('/load'))).toBe(false);
    });

    it('answers false for a model the app does not have', async () => {
      stubFetch(resident(RESIDENT_IMAGE));
      const adapter = new UnslothAdapter();

      await expect(adapter.loadModel('unsloth/Not-Downloaded')).resolves.toBe(false);
      await expect(adapter.unloadModel('unsloth/Not-Downloaded')).resolves.toBe(false);
    });

    it('reports a failed load as false, with the reason on the status', async () => {
      stubFetch([
        ...resident(RESIDENT_IMAGE),
        at('/api/inference/images/load', jsonResponse({ error: 'out of VRAM' }, 500)),
      ]);
      const adapter = new UnslothAdapter();
      const states: Array<{ state?: string; message?: string }> = [];
      adapter.onModelStatus((event) => states.push(event));

      await expect(adapter.loadModel('unsloth/Qwen-Image-2.1-GGUF')).resolves.toBe(false);

      expect(states.at(-1)).toMatchObject({ state: 'error' });
      expect(states.at(-1)?.message).toContain('out of VRAM');
    });

    it('unloads a diffusion model and emits the transition', async () => {
      const fetch = stubFetch([
        ...resident(RESIDENT_IMAGE),
        at('/api/inference/images/unload', jsonResponse({ status: 'ok' })),
      ]);
      const adapter = new UnslothAdapter();
      const states: Array<{ state?: string }> = [];
      adapter.onModelStatus((event) => states.push(event));

      await expect(adapter.unloadModel('unsloth/Qwen-Image-2.1-GGUF')).resolves.toBe(true);

      expect(fetch.to('/api/inference/images/unload')).toHaveLength(1);
      expect(states.map((event) => event.state)).toEqual(['unloaded']);
    });

    it('answers false when an unload fails', async () => {
      stubFetch([
        ...resident(RESIDENT_IMAGE),
        at('/api/inference/images/unload', jsonResponse({ error: 'busy' }, 500)),
      ]);
      const adapter = new UnslothAdapter();

      await expect(adapter.unloadModel('unsloth/Qwen-Image-2.1-GGUF')).resolves.toBe(false);
    });

    it('does not unload a resident text model', async () => {
      const fetch = stubFetch(resident(RESIDENT_IMAGE));
      const adapter = new UnslothAdapter();

      await expect(adapter.unloadModel('unsloth/Qwen3-4B')).resolves.toBe(true);

      expect(fetch.calls.some((call) => call.url.includes('/unload'))).toBe(false);
    });
  });

  describe('the model list fallbacks', () => {
    it('reads video entries from the catalog, with the loaded flag and display name', async () => {
      stubFetch([
        at(
          '/v1/models',
          jsonResponse({
            data: [
              { id: 'unsloth/Wan2.2-T2V', task: 'text-to-video', loaded: false, quant: 'Q4_K_M' },
              {
                id: 'unsloth/Wan2.2-I2V',
                task: 'image-to-video',
                loaded: true,
                display_name: 'Wan 2.2 I2V',
              },
            ],
          }),
        ),
        ...idleStatus(),
      ]);

      const videos = (await new UnslothAdapter().getModels()).filter((model) => model.modality === 'video');

      expect(videos).toHaveLength(2);
      // The catalog is authoritative: it reports exactly what the user downloaded, so an
      // unloaded entry still appears — the panel offers it and `loadModel` fetches it.
      expect(videos[0]).toMatchObject({ id: 'unsloth/Wan2.2-T2V', status: 'unloaded' });
      expect(videos[1]).toMatchObject({ name: 'Wan 2.2 I2V', status: 'loaded' });
    });

    it('falls back to the video status endpoint when the catalog has no video entries', async () => {
      // Older Unsloth builds do not tag video models in `/v1/models`, so the single resident
      // entry from the status route is all the panel can offer.
      stubFetch([
        at('/v1/models', jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B' }] })),
        ...idleStatus({
          video: { loaded: true, repo_id: 'unsloth/Wan2.2-T2V-GGUF', device: 'cuda', model_kind: 'gguf' },
        }),
      ]);

      const videos = (await new UnslothAdapter().getModels()).filter((model) => model.modality === 'video');

      expect(videos).toHaveLength(1);
      expect(videos[0]).toMatchObject({
        id: 'unsloth/Wan2.2-T2V-GGUF',
        name: 'Wan2.2-T2V (GGUF)',
        status: 'loaded',
      });
    });

    it('synthesizes the STT and TTS entries when the catalog has no audio models', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ stt: { available: true, loaded_model: 'whisper-large-v3', loading: false } }),
      ]);

      const audio = (await new UnslothAdapter().getModels()).filter((model) => model.modality === 'audio');

      expect(audio).toHaveLength(2);
      expect(audio[0]).toMatchObject({ id: 'whisper-large-v3', type: 'stt', status: 'loaded' });
      // TTS has no status endpoint, so a resident "default" entry is offered instead.
      expect(audio[1]).toMatchObject({ id: 'default', type: 'tts', status: 'loaded' });
    });

    it('uses the default STT model when nothing is resident, and whispers as a last resort', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ stt: { available: true, loaded_model: null, default_model: 'whisper-small' } }),
      ]);
      const withDefault = (await new UnslothAdapter().getModels()).find((model) => model.type === 'stt');
      expect(withDefault).toMatchObject({ id: 'whisper-small', status: 'unloaded' });

      vi.unstubAllGlobals();
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ stt: { available: true, loaded_model: null, default_model: null } }),
      ]);
      const bare = (await new UnslothAdapter().getModels()).find((model) => model.type === 'stt');
      expect(bare?.id).toBe('whisper-1');
    });

    it('labels audio models readably', async () => {
      stubFetch([
        at(
          '/v1/models',
          jsonResponse({
            data: [
              { id: 'qwen3-asr-0.6b', task: 'automatic-speech-recognition', loaded: true },
              { id: 'unsloth/Spark-TTS-0.5B', task: 'text-to-speech', loaded: true },
              { id: 'unsloth/Named-TTS', task: 'text-to-speech', loaded: true, display_name: 'Named TTS' },
            ],
          }),
        ),
        ...idleStatus(),
      ]);

      const audio = (await new UnslothAdapter().getModels()).filter((model) => model.modality === 'audio');

      expect(audio.map((model) => model.name)).toEqual([
        // The vendor prefix is dropped, the size gains a space and the acronym is capitalised.
        'Qwen3-ASR 0.6B',
        'Spark-TTS 0.5B',
        // A display name from the app wins over the derived one.
        'Named TTS',
      ]);
      expect(audio.map((model) => model.type)).toEqual(['stt', 'tts', 'tts']);
    });
  });

  describe('the video job', () => {
    const VIDEO_MODEL = 'unsloth/Wan2.2-T2V';
    const CLIP = '/api/inference/video/gallery/vid-1/file';

    /** The routes a video job needs, with `progress` answering each poll in turn. */
    function videoRoutes(progress: unknown[]) {
      let poll = 0;
      return [
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ video: { loaded: true, repo_id: VIDEO_MODEL, device: 'cuda' } }),
        at('/api/inference/video/generate', jsonResponse({ status: 'started' })),
        at('/api/inference/video/generate-progress', () => {
          const next = progress[Math.min(poll, progress.length - 1)];
          poll += 1;
          return jsonResponse(next);
        }),
        at(CLIP, () => new Response(new Uint8Array([1, 2, 3]))),
      ];
    }

    it('runs a job, waits for its record and archives the clip', async () => {
      const fetch = stubFetch(
        videoRoutes([
          {
            active: true,
            phase: 'completed',
            video: { id: 'vid-1', seed: 42, num_frames: 48, fps: 24, duration_s: 2 },
          },
        ]),
      );
      const adapter = new UnslothAdapter();

      const result = await adapter.textToVideo(VIDEO_MODEL, 'a fox in a field', {
        seed: 42,
        frames: 48,
        fps: 24,
        width: 832,
        height: 480,
      });

      // The job body mirrors the request, and the seed is the one the caller asked for.
      expect(fetch.bodyTo('/api/inference/video/generate')).toMatchObject({
        prompt: 'a fox in a field',
        num_frames: 48,
        fps: 24,
        width: 832,
        seed: 42,
      });
      // Archived into the Studio outputs, named after the gallery id.
      expect(result.videoFile).toContain('/api/files/lofiaistudio/videos/');
      expect(result.videoFile).toContain('unsloth-vid-1.mp4');
      expect(result).toMatchObject({ duration: 2, frames: 48 });
      expect(fetch.to(CLIP)).toHaveLength(1);
    });

    it('derives the duration from the frame count when the app does not report one', async () => {
      // 60 frames at 24 fps, with no `duration_s` and no counts echoed back on the record.
      stubFetch(videoRoutes([{ active: true, phase: 'completed', video: { id: 'vid-1', seed: 7 } }]));
      const adapter = new UnslothAdapter();

      const result = await adapter.textToVideo(VIDEO_MODEL, 'a fox', { seed: 7, frames: 60, fps: 24 });

      expect(result).toMatchObject({ frames: 60, duration: 2.5 });
    });

    it('animates a first frame', async () => {
      const fetch = stubFetch(videoRoutes([{ active: true, phase: 'completed', video: { id: 'vid-1', seed: 5 } }]));
      const adapter = new UnslothAdapter();

      await adapter.imageToVideo(VIDEO_MODEL, 'a fox turns', null, 'data:image/png;base64,AA', { seed: 5 });

      expect(fetch.bodyTo('/api/inference/video/generate')).toMatchObject({
        first_frame: 'data:image/png;base64,AA',
      });
    });

    it('ignores a stale completed record and waits for its own seed', async () => {
      // The progress route is single-job and keeps the last record around, so a seed that does
      // not match — with no `active` phase seen since the poll started — is "not mine yet".
      stubFetch(
        videoRoutes([
          { phase: 'completed', video: { id: 'old', seed: 999 } },
          { active: true, phase: 'completed', video: { id: 'vid-1', seed: 42 } },
        ]),
      );
      const adapter = new UnslothAdapter();

      const result = await adapter.textToVideo(VIDEO_MODEL, 'a fox', { seed: 42, frames: 48, fps: 24 });

      expect(result.videoFile).toContain('unsloth-vid-1.mp4');
    });

    it('reports a failed job with the reason the app gave', async () => {
      stubFetch(videoRoutes([{ phase: 'failed', error: 'CUDA out of memory' }]));
      const adapter = new UnslothAdapter();

      await expect(adapter.textToVideo(VIDEO_MODEL, 'a fox', {})).rejects.toThrow('CUDA out of memory');
    });

    it('falls back to its own message when a failed job carries no reason', async () => {
      stubFetch(videoRoutes([{ phase: 'failed' }]));
      const adapter = new UnslothAdapter();

      await expect(adapter.textToVideo(VIDEO_MODEL, 'a fox', {})).rejects.toThrow('Unsloth video generation failed');
    });

    it('gives up when the job never reports', async () => {
      stubFetch(videoRoutes([{ active: true, phase: 'running' }]));
      const adapter = new UnslothAdapter();
      // `waitForVideo` is private, and the public path would poll 1800 times with a one-second
      // sleep between attempts. Reaching it with a zero budget pins the give-up arm instead of
      // waiting half an hour for it.
      const waitForVideo = (adapter as unknown as { waitForVideo(seed: number, max: number): Promise<unknown> })
        .waitForVideo;

      await expect(waitForVideo.call(adapter, 42, 0)).rejects.toThrow('Unsloth video job timed out');
    });

    it('refuses a job when no video model is resident', async () => {
      stubFetch([at('/v1/models', jsonResponse({ data: [] })), ...idleStatus()]);
      const adapter = new UnslothAdapter();

      await expect(adapter.textToVideo(VIDEO_MODEL, 'a fox', {})).rejects.toThrow('Unsloth has no video model loaded');
    });

    it('refuses an image job when no image model is resident', async () => {
      stubFetch([at('/v1/models', jsonResponse({ data: [] })), ...idleStatus()]);
      const adapter = new UnslothAdapter();

      await expect(adapter.textToImage('unsloth/Qwen-Image', 'a cat', null, {})).rejects.toThrow(
        'Unsloth has no image model loaded',
      );
    });
  });

  describe('audio payloads', () => {
    const TRANSCRIBE = '/v1/audio/transcriptions';

    /** The file the adapter uploaded on the first call to `path`. */
    function uploaded(fetch: ReturnType<typeof stubFetch>, path = TRANSCRIBE): File {
      const form = fetch.to(path)[0]?.init?.body as FormData;
      return form.get('file') as File;
    }

    /** A route table that accepts a transcription and answers with text. */
    function transcription(extra: Route[] = []) {
      return [...extra, at(TRANSCRIBE, jsonResponse({ text: 'hello there' }))];
    }

    it('uploads a base64 data URL with its own mime and extension', async () => {
      const fetch = stubFetch(transcription());
      const adapter = new UnslothAdapter();

      const result = await adapter.transcribe('whisper-large-v3', 'data:audio/mpeg;base64,QUJD', {});

      expect(result).toEqual({ text: 'hello there', duration: 0 });
      expect(uploaded(fetch).name).toBe('audio.mp3');
      expect(uploaded(fetch).size).toBe(3);
    });

    it('decodes a percent-encoded data URL and falls back to wav for an unstated mime', async () => {
      const fetch = stubFetch(transcription());
      const adapter = new UnslothAdapter();

      await adapter.transcribe('whisper-1', `data:;charset=utf-8,${encodeURIComponent('hi there')}`, {});

      // No mime in the metadata means the OpenAI default.
      expect(uploaded(fetch).name).toBe('audio.wav');
      expect(uploaded(fetch).size).toBe('hi there'.length);
    });

    it('refuses a data URL with no payload', async () => {
      stubFetch(transcription());
      const adapter = new UnslothAdapter();

      await expect(adapter.transcribe('whisper-1', 'data:audio/wav;base64', {})).rejects.toThrow(
        'Invalid audio data URL',
      );
    });

    it('downloads an http clip, taking its extension from the content type', async () => {
      const fetch = stubFetch([
        at(
          '/clips/talk.flac',
          () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'audio/flac' } }),
        ),
        ...transcription(),
      ]);
      const adapter = new UnslothAdapter();

      await adapter.transcribe('whisper-1', 'http://localhost:8888/clips/talk.flac', {});

      expect(uploaded(fetch).name).toBe('audio.flac');
    });

    it('refuses an http clip it cannot download', async () => {
      stubFetch([at('/clips/gone.mp3', jsonResponse({ error: 'gone' }, 404)), ...transcription()]);
      const adapter = new UnslothAdapter();

      await expect(adapter.transcribe('whisper-1', 'http://localhost:8888/clips/gone.mp3', {})).rejects.toThrow(
        'Failed to fetch audio (HTTP 404)',
      );
    });

    it('treats a bare payload as base64 wav', async () => {
      const fetch = stubFetch(transcription());
      const adapter = new UnslothAdapter();

      await adapter.transcribe('whisper-1', 'QUJD', {});

      expect(uploaded(fetch).name).toBe('audio.wav');
      expect(uploaded(fetch).size).toBe(3);
    });

    it('names the other container extensions it can meet', async () => {
      const cases: Array<[string, string]> = [
        ['audio/ogg', '.ogg'],
        ['audio/mp4', '.m4a'],
        ['audio/x-m4a', '.m4a'],
        ['audio/webm', '.webm'],
        ['audio/wav', '.wav'],
      ];

      for (const [index, [mime, extension]] of cases.entries()) {
        const fetch = stubFetch([
          at(`/clips/${index}`, () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': mime } })),
          ...transcription(),
        ]);

        await new UnslothAdapter().transcribe('whisper-1', `http://localhost:8888/clips/${index}`, {});

        expect(uploaded(fetch).name).toBe(`audio${extension}`);
      }
    });

    it('sends the model and language only when they are not the defaults', async () => {
      const fetch = stubFetch(transcription());
      const adapter = new UnslothAdapter();

      await adapter.transcribe('default', 'QUJD', { language: 'auto' });
      const defaults = fetch.to(TRANSCRIBE)[0]?.init?.body as FormData;
      // 'default' means "whatever the app has resident", and 'auto' means "detect it".
      expect(defaults.get('model')).toBeNull();
      expect(defaults.get('language')).toBeNull();
      expect(defaults.get('response_format')).toBe('json');

      await adapter.transcribe('whisper-large-v3', 'QUJD', { language: 'en' });
      const named = fetch.to(TRANSCRIBE)[1]?.init?.body as FormData;
      expect(named.get('model')).toBe('whisper-large-v3');
      expect(named.get('language')).toBe('en');
    });

    it('reports a failed transcription with the server’s detail', async () => {
      stubFetch([at(TRANSCRIBE, () => new Response('model not found', { status: 500 }))]);
      const adapter = new UnslothAdapter();

      await expect(adapter.transcribe('whisper-1', 'QUJD', {})).rejects.toThrow(
        'Unsloth transcription failed: HTTP 500 — model not found',
      );
    });

    it('reports a failed synthesis, and an empty clip as its own failure', async () => {
      stubFetch([at('/v1/audio/speech', () => new Response('no voice', { status: 500 }))]);
      await expect(new UnslothAdapter().synthesize('default', 'hello', {})).rejects.toThrow(
        'Unsloth speech synthesis failed: HTTP 500 — no voice',
      );

      vi.unstubAllGlobals();
      stubFetch([at('/v1/audio/speech', () => new Response(new Uint8Array([]), { status: 200 }))]);
      await expect(new UnslothAdapter().synthesize('default', 'hello', {})).rejects.toThrow(
        'Unsloth returned empty audio',
      );
    });
  });

  describe('usage and the failure message', () => {
    it('reports the counts a reply did carry, from either the usage block or the timings', async () => {
      const reported: unknown[] = [];
      const ask = async (extra: Record<string, unknown>) => {
        stubFetch([at('/v1/chat/completions', jsonResponse({ choices: [{ message: { content: 'Hi' } }], ...extra }))]);
        await new UnslothAdapter().complete('unsloth/Qwen3-4B', 'hello', {}, undefined, (usage) =>
          reported.push(usage),
        );
      };

      // A prompt-only block: the completion side must stay absent rather than become zero.
      await ask({ usage: { prompt_tokens: 3 } });
      expect(reported).toEqual([{ prompt: 3, total: 3 }]);

      reported.length = 0;
      // llama.cpp reports `timings` instead of `usage`, and may know only the output side.
      await ask({ timings: { predicted_n: 4 } });
      expect(reported).toEqual([{ completion: 4, total: 4 }]);

      reported.length = 0;
      await ask({});
      // Nothing reported: the adapter stays silent rather than sending zeros.
      expect(reported).toEqual([]);
    });

    it('reports only the status when an error body carries no detail', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at('/api/inference/images/generate', () => new Response('', { status: 500 })),
      ]);
      const adapter = new UnslothAdapter();

      await expect(adapter.textToImage('unsloth/Qwen-Image', 'a cat', null, {})).rejects.toThrow(
        'Unsloth /api/inference/images/generate failed: HTTP 500',
      );
    });

    it('reports only the status when the error body cannot be read', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at('/api/inference/images/generate', () => {
          const response = new Response('already read', { status: 500 });
          // A body another reader consumed: `text()` then rejects, which is the arm
          // `failureMessage` guards so the status alone still reaches the caller.
          void response.text();
          return response;
        }),
      ]);
      const adapter = new UnslothAdapter();

      await expect(adapter.textToImage('unsloth/Qwen-Image', 'a cat', null, {})).rejects.toThrow(
        'Unsloth /api/inference/images/generate failed: HTTP 500',
      );
    });
  });

  describe('degraded servers', () => {
    it('reports a status response that is not ok as offline', async () => {
      // The status route is what the Servers panel polls, so a refused one is offline, not an
      // exception the poll would have to catch.
      stubFetch([at('/v1/models', jsonResponse({ error: 'busy' }, 503))]);
      const adapter = new UnslothAdapter();

      await expect(adapter.getStatus()).resolves.toEqual({
        type: 'unsloth',
        connected: false,
        endpoint: 'http://localhost:8888',
        models: [],
      });
    });

    it('answers with no models when every listing endpoint fails', async () => {
      // Each of the four readers is guarded on its own: one failing endpoint must not take the
      // panel down with it, and the others are still asked.
      stubFetch([
        at('/v1/models', jsonResponse({ error: 'down' }, 500)),
        at('/api/inference/images/status', jsonResponse({ error: 'down' }, 500)),
        at('/api/inference/video/status', jsonResponse({ error: 'down' }, 500)),
        at('/api/inference/audio/stt/status', jsonResponse({ error: 'down' }, 500)),
      ]);

      await expect(new UnslothAdapter().getModels()).resolves.toEqual([]);
    });

    it('still offers the resident video and audio models when the catalog fails', async () => {
      // The catalog is the authoritative list, but a broken one must not hide the models the
      // status endpoints can still report.
      stubFetch([
        at('/v1/models', jsonResponse({ error: 'down' }, 500)),
        ...idleStatus({
          video: { loaded: true, repo_id: 'unsloth/Wan2.2-T2V' },
          stt: { available: true, loaded_model: 'whisper-large-v3' },
        }),
      ]);

      const models = await new UnslothAdapter().getModels();

      expect(models.filter((model) => model.modality === 'video')).toHaveLength(1);
      expect(models.filter((model) => model.modality === 'audio')).toHaveLength(2);
      expect(models.filter((model) => model.modality === 'text')).toEqual([]);
    });

    it('answers with no catalog models when the payload carries no data array', async () => {
      stubFetch([at('/v1/models', jsonResponse({})), ...idleStatus()]);

      const models = await new UnslothAdapter().getModels();

      // Only the synthesized STT/TTS entries remain.
      expect(models.map((model) => model.id)).toEqual(['whisper-large-v3', 'default']);
    });
  });

  describe('image editing', () => {
    const IMAGE_MODEL = 'unsloth/Qwen-Image-2.1-GGUF';
    const GALLERY = '/api/inference/images/gallery/img-1/file';

    /** The routes an image job needs. */
    function imageRoutes(generate: Route) {
      return [
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: IMAGE_MODEL } }),
        at('/api/inference/images/generate', generate),
        at(GALLERY, () => new Response(new Uint8Array([7, 7]))),
      ];
    }

    it('sends a reference image as an edit, with the strength', async () => {
      const fetch = stubFetch(imageRoutes(jsonResponse({ images: [{ id: 'img-1', seed: 3, url: GALLERY }] })));
      const adapter = new UnslothAdapter();

      const result = await adapter.imageToImage(IMAGE_MODEL, 'a cat in a hat', 'blurry', 'data:image/png;base64,AA', {
        seed: 3,
        strength: 0.4,
      });

      expect(fetch.bodyTo('/api/inference/images/generate')).toMatchObject({
        prompt: 'a cat in a hat',
        negative_prompt: 'blurry',
        init_image: 'data:image/png;base64,AA',
        // The engine decides pipeline vs edit from `workflow`.
        workflow: 'edit',
        strength: 0.4,
      });
      expect(result.images[0]).toContain('unsloth-img-1.png');
    });

    it('accepts a denoising strength, and defaults to 0.7 when neither is given', async () => {
      const fetch = stubFetch(imageRoutes(jsonResponse({ images: [{ id: 'img-1', url: GALLERY }] })));
      const adapter = new UnslothAdapter();

      await adapter.imageToImage(IMAGE_MODEL, 'a cat', null, 'data:image/png;base64,AA', {
        denoisingStrength: 0.55,
      });
      expect(fetch.bodyTo('/api/inference/images/generate').strength).toBe(0.55);

      await adapter.imageToImage(IMAGE_MODEL, 'a cat', null, 'data:image/png;base64,AA', {});
      expect(fetch.bodyTo('/api/inference/images/generate', 1).strength).toBe(0.7);
    });

    it('does not mark a plain text-to-image request as an edit', async () => {
      const fetch = stubFetch(imageRoutes(jsonResponse({ images: [{ id: 'img-1', url: GALLERY }] })));
      const adapter = new UnslothAdapter();

      await adapter.textToImage(IMAGE_MODEL, 'a cat', null, {});

      const body = fetch.bodyTo('/api/inference/images/generate');
      expect(body).not.toHaveProperty('init_image');
      expect(body).not.toHaveProperty('workflow');
    });

    it('reports an empty gallery as its own failure', async () => {
      stubFetch(imageRoutes(jsonResponse({ images: [] })));
      const adapter = new UnslothAdapter();

      await expect(adapter.textToImage(IMAGE_MODEL, 'a cat', null, {})).rejects.toThrow(
        'Unsloth did not return an image',
      );
    });
  });

  describe('the remaining chat and stream arms', () => {
    it('reports a failed completion with the server’s detail', async () => {
      stubFetch([at('/v1/chat/completions', () => new Response('model not loaded', { status: 400 }))]);

      await expect(new UnslothAdapter().complete('unsloth/Qwen3-4B', 'hello', {})).rejects.toThrow(
        'Unsloth chat completion failed: HTTP 400 — model not loaded',
      );
    });

    it('refuses a stream with no body', async () => {
      stubFetch([at('/v1/chat/completions', () => new Response(null, { status: 200 }))]);

      await expect(new UnslothAdapter().complete('unsloth/Qwen3-4B', 'hello', {}, () => {})).rejects.toThrow(
        'Unsloth returned no response body',
      );
    });

    it('finishes a stream that closes without [DONE]', async () => {
      // A dropped connection mid-stream: the deltas already read are kept, and the usage the
      // stream did report is still handed over rather than lost with the missing frame.
      const encoder = new TextEncoder();
      const frames = [
        'data: {"choices":[{"delta":{"content":"par"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"tial"}}],"usage":{"prompt_tokens":2,"completion_tokens":2}}\n\n',
      ];
      stubFetch([
        at('/v1/chat/completions', () => {
          let index = 0;
          return new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                if (index < frames.length) controller.enqueue(encoder.encode(frames[index++]));
                else controller.close();
              },
            }),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }),
      ]);

      const tokens: string[] = [];
      const usage: unknown[] = [];
      const text = await new UnslothAdapter().complete(
        'unsloth/Qwen3-4B',
        'hello',
        {},
        (token) => tokens.push(token),
        (value) => usage.push(value),
      );

      expect(text).toBe('partial');
      expect(tokens).toEqual(['par', 'tial']);
      expect(usage).toEqual([{ prompt: 2, completion: 2, total: 4 }]);
    });
  });

  describe('the remaining management arms', () => {
    it('accepts a video job record that matches the seed before it is completed', async () => {
      // The progress route can name the record while it is still running; a seed match is
      // enough to claim it.
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ video: { loaded: true, repo_id: 'unsloth/Wan2.2-T2V' } }),
        at('/api/inference/video/generate', jsonResponse({ status: 'started' })),
        at(
          '/api/inference/video/generate-progress',
          jsonResponse({
            phase: 'running',
            video: { id: 'vid-1', seed: 11 },
          }),
        ),
        at('/api/inference/video/gallery/vid-1/file', () => new Response(new Uint8Array([1]))),
      ]);

      const result = await new UnslothAdapter().textToVideo('unsloth/Wan2.2-T2V', 'a fox', { seed: 11, fps: 24 });

      expect(result.videoFile).toContain('unsloth-vid-1.mp4');
    });

    it('unloads a video model through the video route', async () => {
      const fetch = stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ video: { loaded: true, repo_id: 'unsloth/Wan2.2-T2V' } }),
        at('/api/inference/video/unload', jsonResponse({ status: 'ok' })),
      ]);

      await expect(new UnslothAdapter().unloadModel('unsloth/Wan2.2-T2V')).resolves.toBe(true);

      expect(fetch.to('/api/inference/video/unload')).toHaveLength(1);
    });

    it('names a specific TTS model when one is asked for', async () => {
      const fetch = stubFetch([at('/v1/audio/speech', () => new Response(new Uint8Array([1, 2])))]);

      await new UnslothAdapter().synthesize('unsloth/Spark-TTS-0.5B', 'hello', {});

      expect(fetch.bodyTo('/v1/audio/speech')).toMatchObject({ model: 'unsloth/Spark-TTS-0.5B' });
    });

    it('reports a load that failed without an Error as a plain load failure', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at('/api/inference/images/load', () => {
          // A transport-level failure can surface as a string rather than an Error.
          throw 'socket closed';
        }),
      ]);
      const adapter = new UnslothAdapter();
      const states: Array<{ state?: string; message?: string }> = [];
      adapter.onModelStatus((event) => states.push(event));

      await expect(adapter.loadModel('unsloth/Qwen-Image')).resolves.toBe(false);

      expect(states.at(-1)).toMatchObject({ state: 'error', message: 'Load failed' });
    });
  });

  describe('the last few shapes', () => {
    it('reports a connected status with its models', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B' }] })),
        ...idleStatus({ stt: { available: true, loaded_model: 'whisper-large-v3' } }),
      ]);

      const status = await new UnslothAdapter().getStatus();

      expect(status).toMatchObject({ type: 'unsloth', connected: true, endpoint: 'http://localhost:8888' });
      expect(status.models.map((model) => model.id)).toContain('unsloth/Qwen3-4B');
    });

    it('answers an empty completion when the reply carries no choices', async () => {
      stubFetch([at('/v1/chat/completions', jsonResponse({}))]);

      await expect(new UnslothAdapter().complete('unsloth/Qwen3-4B', 'hello', {})).resolves.toBe('');
    });

    it('finishes a stream that closes without [DONE] and without usage', async () => {
      const encoder = new TextEncoder();
      const frame = 'data: {"choices":[{"delta":{"content":"tail"}}]}\n\n';
      stubFetch([
        at('/v1/chat/completions', () => {
          let sent = false;
          return new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                if (!sent) {
                  sent = true;
                  controller.enqueue(encoder.encode(frame));
                } else {
                  controller.close();
                }
              },
            }),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }),
      ]);

      const usage: unknown[] = [];
      const text = await new UnslothAdapter().complete(
        'unsloth/Qwen3-4B',
        'hello',
        {},
        () => {},
        (value) => usage.push(value),
      );

      expect(text).toBe('tail');
      // Nothing was reported, so nothing is sent — not a zero.
      expect(usage).toEqual([]);
    });

    it('reports an image reply with no gallery key as an empty gallery', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at('/api/inference/images/generate', jsonResponse({ status: 'ok' })),
      ]);

      await expect(new UnslothAdapter().textToImage('unsloth/Qwen-Image', 'a cat', null, {})).rejects.toThrow(
        'Unsloth did not return an image',
      );
    });

    it('builds a gallery URL for a record that names none', async () => {
      const fetch = stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at('/api/inference/images/generate', jsonResponse({ images: [{ id: 'img-9', seed: 1 }] })),
        at('/api/inference/images/gallery/img-9/file', () => new Response(new Uint8Array([1]))),
      ]);

      const result = await new UnslothAdapter().textToImage('unsloth/Qwen-Image', 'a cat', null, {});

      // The download goes to the route the app would have named, tagged for the archiver.
      const download = fetch.to('/api/inference/images/gallery/img-9/file')[0]?.url ?? '';
      expect(download).toContain('filename=unsloth-img-9.png');
      expect(result.images[0]).toContain('unsloth-img-9.png');
    });

    it('keeps an absolute gallery URL as it is, appending with the right separator', async () => {
      const fetch = stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ image: { loaded: true, repo_id: 'unsloth/Qwen-Image' } }),
        at(
          '/api/inference/images/generate',
          jsonResponse({ images: [{ id: 'img-1', url: 'http://cdn.test/img.png?token=1' }] }),
        ),
        at('/img.png', () => new Response(new Uint8Array([1]))),
      ]);

      await new UnslothAdapter().textToImage('unsloth/Qwen-Image', 'a cat', null, {});

      // `?token=1` is already there, so the filename is joined with `&` rather than a second `?`.
      expect(fetch.to('/img.png')[0]?.url).toBe('http://cdn.test/img.png?token=1&filename=unsloth-img-1.png');
    });

    it('reports a zero duration when the frame rate is unusable', async () => {
      stubFetch([
        at('/v1/models', jsonResponse({ data: [] })),
        ...idleStatus({ video: { loaded: true, repo_id: 'unsloth/Wan2.2-T2V' } }),
        at('/api/inference/video/generate', jsonResponse({ status: 'started' })),
        at(
          '/api/inference/video/generate-progress',
          jsonResponse({ active: true, phase: 'completed', video: { id: 'vid-1', seed: 3 } }),
        ),
        at('/api/inference/video/gallery/vid-1/file', () => new Response(new Uint8Array([1]))),
      ]);

      // A record with no duration and a frame rate of zero: dividing would be a lie.
      const result = await new UnslothAdapter().textToVideo('unsloth/Wan2.2-T2V', 'a fox', {
        seed: 3,
        frames: 48,
        fps: 0,
      });

      expect(result).toMatchObject({ frames: 48, duration: 0 });
    });

    it('answers an empty transcription when the reply carries no text', async () => {
      stubFetch([at('/v1/audio/transcriptions', jsonResponse({}))]);

      await expect(new UnslothAdapter().transcribe('whisper-1', 'QUJD', {})).resolves.toEqual({
        text: '',
        duration: 0,
      });
    });

    it('defaults a clip download with no content type to wav', async () => {
      const fetch = stubFetch([
        at('/clips/plain', () => new Response(new Uint8Array([1, 2]))),
        at('/v1/audio/transcriptions', jsonResponse({ text: 'ok' })),
      ]);

      await new UnslothAdapter().transcribe('whisper-1', 'http://localhost:8888/clips/plain', {});

      const form = fetch.to('/v1/audio/transcriptions')[0]?.init?.body as FormData;
      expect((form.get('file') as File).name).toBe('audio.wav');
    });
  });
});
