import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComfyUIAdapter } from './comfyui.js';

/**
 * Tests for the ComfyUI adapter.
 *
 * It was at 2% — 219 uncovered lines, the largest single gap in the server. The
 * adapter talks to a local ComfyUI over the global `fetch`, so everything here is
 * driven by a stubbed fetch and no instance is required.
 *
 * `persistOutputs` is stubbed because it writes generated files to disk; the
 * adapter's job is to hand it the right URLs, which is what these assert.
 */
vi.mock('../services/outputs.js', () => ({
  persistOutputs: vi.fn(async (_kind: string, urls: string[]) => urls),
}));

/** A fetch response carrying `body` as JSON. */
function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
    arrayBuffer: async () => new ArrayBuffer(0),
  } as unknown as Response;
}

/** Installs a fetch stub whose behaviour is decided per request URL. */
function installFetch(route: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn((input: unknown, init?: RequestInit) => route(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** An `object_info` payload for one loader node. */
function objectInfo(nodeName: string, field: string, values: string[]) {
  return { [nodeName]: { input: { required: { [field]: [values] } } } };
}

const ENDPOINT = 'http://comfy.test';

/**
 * The adapter's cached model list. `_models` is protected on the base class and has
 * no public reader, so this reaches in deliberately — the point of the assertion is
 * that `disconnect` clears it.
 */
function cachedModels(adapter: ComfyUIAdapter): unknown[] {
  return (adapter as unknown as { _models: unknown[] })._models;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ComfyUIAdapter basics', () => {
  it('reports the modalities it serves', () => {
    expect(new ComfyUIAdapter(ENDPOINT).getSupportedModalities()).toEqual(['image', 'video', '3d']);
  });

  it('connects when ComfyUI answers and loads its models', async () => {
    const fetchMock = installFetch((url) =>
      url.endsWith('/system_stats') ? jsonResponse({ system: { devices: [] } }) : jsonResponse({}),
    );
    const adapter = new ComfyUIAdapter(ENDPOINT);

    await expect(adapter.connect()).resolves.toBe(true);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${ENDPOINT}/system_stats`);
    expect(adapter.isConnected()).toBe(true);
  });

  it('reports a failed connect when ComfyUI answers with an error', async () => {
    installFetch(() => jsonResponse({}, 503));
    const adapter = new ComfyUIAdapter(ENDPOINT);

    await expect(adapter.connect()).resolves.toBe(false);
    expect(adapter.isConnected()).toBe(false);
  });

  it('reports a failed connect when ComfyUI is not reachable at all', async () => {
    // The common case in practice: nothing is listening on 8188.
    installFetch(() => {
      throw new Error('ECONNREFUSED');
    });
    const adapter = new ComfyUIAdapter(ENDPOINT);

    await expect(adapter.connect()).resolves.toBe(false);
  });

  it('forgets its models on disconnect', async () => {
    installFetch((url) =>
      url.includes('/object_info/CheckpointLoaderSimple')
        ? jsonResponse(objectInfo('CheckpointLoaderSimple', 'ckpt_name', ['a.safetensors']))
        : jsonResponse({}),
    );
    const adapter = new ComfyUIAdapter(ENDPOINT);
    await adapter.connect();
    expect(cachedModels(adapter)).toHaveLength(1);

    await adapter.disconnect();

    expect(adapter.isConnected()).toBe(false);
    expect(cachedModels(adapter)).toEqual([]);
  });
});

describe('getStatus', () => {
  it('reports connected with VRAM when the device is described', async () => {
    installFetch((url) =>
      url.endsWith('/system_stats')
        ? jsonResponse({ system: { devices: [{ vram_total: 24_000, vram_used: 6_000 }] } })
        : jsonResponse({}),
    );

    const status = await new ComfyUIAdapter(ENDPOINT).getStatus();

    expect(status).toMatchObject({
      type: 'comfyui',
      connected: true,
      endpoint: ENDPOINT,
      vramTotal: 24_000,
      vramUsage: 6_000,
    });
  });

  it('omits VRAM keys when no device is described', async () => {
    // Absent rather than present-and-undefined, which is what the shared
    // `RuntimeStatus` shape and `exactOptionalPropertyTypes` require.
    installFetch((url) => (url.endsWith('/system_stats') ? jsonResponse({ system: {} }) : jsonResponse({})));

    const status = await new ComfyUIAdapter(ENDPOINT).getStatus();

    expect(status.connected).toBe(true);
    expect('vramTotal' in status).toBe(false);
    expect('vramUsage' in status).toBe(false);
  });

  it('reports disconnected when ComfyUI is unreachable', async () => {
    installFetch(() => {
      throw new Error('ECONNREFUSED');
    });

    const status = await new ComfyUIAdapter(ENDPOINT).getStatus();

    expect(status).toMatchObject({ type: 'comfyui', connected: false, models: [] });
  });

  it('reports disconnected when ComfyUI answers with an error', async () => {
    installFetch(() => jsonResponse({}, 500));

    await expect(new ComfyUIAdapter(ENDPOINT).getStatus()).resolves.toMatchObject({ connected: false });
  });
});

describe('getModels', () => {
  /** Routes the five loader lookups to the given node lists. */
  function stubLoaders(loaders: {
    checkpoints?: string[];
    imageOnly?: string[];
    unets?: string[];
    clips?: string[];
    vaes?: string[];
  }) {
    return installFetch((url) => {
      if (url.includes('/object_info/CheckpointLoaderSimple')) {
        return jsonResponse(objectInfo('CheckpointLoaderSimple', 'ckpt_name', loaders.checkpoints ?? []));
      }
      if (url.includes('/object_info/ImageOnlyCheckpointLoader')) {
        return jsonResponse(objectInfo('ImageOnlyCheckpointLoader', 'ckpt_name', loaders.imageOnly ?? []));
      }
      if (url.includes('/object_info/UNETLoader')) {
        return jsonResponse(objectInfo('UNETLoader', 'unet_name', loaders.unets ?? []));
      }
      if (url.includes('/object_info/CLIPLoader')) {
        return jsonResponse(objectInfo('CLIPLoader', 'clip_name', loaders.clips ?? []));
      }
      if (url.includes('/object_info/VAELoader')) {
        return jsonResponse(objectInfo('VAELoader', 'vae_name', loaders.vaes ?? []));
      }
      return jsonResponse({}, 404);
    });
  }

  it('maps checkpoints to image models with the extension stripped from the name', async () => {
    stubLoaders({ checkpoints: ['sd_xl_base_1.0.safetensors', 'legacy.ckpt'] });

    const models = await new ComfyUIAdapter(ENDPOINT).getModels();

    expect(models.map((model) => model.name)).toEqual(['sd_xl_base_1.0', 'legacy']);
    expect(models[0]).toMatchObject({
      id: 'sd_xl_base_1.0.safetensors',
      modality: 'image',
      runtime: 'comfyui',
      status: 'unloaded',
    });
  });

  it('survives a loader that is not installed at all', async () => {
    // Every lookup is `.catch(() => ({}))`, so a ComfyUI without a given custom node
    // has to yield an empty list rather than a failure.
    installFetch(() => jsonResponse({}, 404));

    await expect(new ComfyUIAdapter(ENDPOINT).getModels()).resolves.toEqual([]);
  });

  it('treats only the Wan family of unets as video models', async () => {
    stubLoaders({
      unets: ['wan2.2_ti2v_5B.safetensors', 'flux1-dev.safetensors', 'wan2.1_i2v.safetensors'],
      clips: ['umt5_xxl.safetensors'],
      vaes: ['wan_2.1_vae.safetensors'],
    });

    const video = (await new ComfyUIAdapter(ENDPOINT).getModels()).filter((model) => model.modality === 'video');

    expect(video.map((model) => model.id)).toEqual(['wan2.2_ti2v_5B.safetensors', 'wan2.1_i2v.safetensors']);
    expect(video[0]?.metadata).toMatchObject({
      clipName: 'umt5_xxl.safetensors',
      vaeName: 'wan_2.1_vae.safetensors',
    });
  });

  it('falls back to the first clip and vae when none is Wan-named', async () => {
    stubLoaders({
      unets: ['wan2.2_ti2v_5B.safetensors'],
      clips: ['some_clip.safetensors'],
      vaes: ['some_vae.safetensors'],
    });

    const video = (await new ComfyUIAdapter(ENDPOINT).getModels()).find((model) => model.modality === 'video');

    expect(video?.metadata).toMatchObject({ clipName: 'some_clip.safetensors', vaeName: 'some_vae.safetensors' });
  });

  it('recognises the known 3D model families among the unets', async () => {
    stubLoaders({
      unets: ['trellis-image-large.safetensors', 'hunyuan3d-v2.safetensors', 'flux1-dev.safetensors'],
    });

    const threeD = (await new ComfyUIAdapter(ENDPOINT).getModels()).filter((model) => model.modality === '3d');

    expect(threeD.map((model) => model.id)).toEqual(['trellis-image-large.safetensors', 'hunyuan3d-v2.safetensors']);
    expect(threeD[0]).toMatchObject({ name: 'trellis-image-large', defaultFormat: 'glb', supportsImageTo3D: true });
  });

  it('keeps a Wan unet out of the 3D list even if its name matches', async () => {
    // `isVideoUnet` is checked first, so a name matching both is a video model.
    stubLoaders({ unets: ['wan2.1_i2v_3d.safetensors'] });

    const models = await new ComfyUIAdapter(ENDPOINT).getModels();

    expect(models.filter((model) => model.modality === 'video')).toHaveLength(1);
    expect(models.filter((model) => model.modality === '3d')).toHaveLength(0);
  });

  it('finds 3D checkpoints that live under the image-only loader', async () => {
    // Hunyuan3D v2 ships as an image-only checkpoint and never appears under
    // UNETLoader, so it would otherwise be invisible.
    stubLoaders({ imageOnly: ['hunyuan_3d_v2.1.safetensors', 'some_sd15.safetensors'] });

    const threeD = (await new ComfyUIAdapter(ENDPOINT).getModels()).filter((model) => model.modality === '3d');

    expect(threeD.map((model) => model.id)).toEqual(['hunyuan_3d_v2.1.safetensors']);
    expect(threeD[0]?.metadata).toMatchObject({ loader: 'ImageOnlyCheckpointLoader' });
  });

  it('returns an empty list rather than throwing when the whole lookup fails', async () => {
    installFetch(() => {
      throw new Error('ECONNREFUSED');
    });

    await expect(new ComfyUIAdapter(ENDPOINT).getModels()).resolves.toEqual([]);
  });
});

describe('image generation', () => {
  /** A `/history` payload whose single node reported one saved PNG. */
  const ONE_PNG = { '9': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } };

  const params = { seed: 42 } as Parameters<ComfyUIAdapter['textToImage']>[3];

  /** Routes `/prompt` and `/history` so a run finishes on the first poll. */
  function stubRun(outputs: unknown = ONE_PNG) {
    return installFetch((url) => {
      if (url.endsWith('/prompt')) return jsonResponse({ prompt_id: 'p1' });
      if (url.includes('/history/p1')) return jsonResponse({ p1: { outputs } });
      if (url.endsWith('/upload/image')) return jsonResponse({ name: 'uploaded.png' });
      if (url.startsWith('http://images.test')) return jsonResponse({});
      return jsonResponse({}, 404);
    });
  }

  it('runs a text-to-image job and returns the persisted assets', async () => {
    const fetchMock = stubRun();

    const result = await new ComfyUIAdapter(ENDPOINT).textToImage('sd.safetensors', 'a cat', null, params);

    expect(result.seeds).toEqual([42]);
    expect(result.images).toEqual([`${ENDPOINT}/view?filename=out.png&subfolder=&type=output`]);

    const promptCall = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/prompt'));
    expect(JSON.parse(String((promptCall?.[1] as RequestInit).body))).toMatchObject({
      client_id: expect.any(String),
      prompt: expect.any(Object),
    });
  });

  it('picks a random seed when the request does not carry one', async () => {
    stubRun();

    const result = await new ComfyUIAdapter(ENDPOINT).textToImage('sd.safetensors', 'a cat', null, {} as never);

    expect(result.seeds).toHaveLength(1);
    expect(result.seeds[0]).toBeGreaterThanOrEqual(0);
    expect(result.seeds[0]).toBeLessThan(2147483647);
  });

  it('times out when ComfyUI never reports a usable asset', async () => {
    // Note the behaviour this pins: a history entry that exists but classifies to
    // nothing does *not* fail fast -- the poll continues to `maxAttempts` and only
    // then throws "timed out". That is why the message is what it is.
    vi.useFakeTimers();
    try {
      stubRun({ '9': { text: 'nothing to see' } });

      const promise = new ComfyUIAdapter(ENDPOINT).textToImage('sd.safetensors', 'a cat', null, params);
      const assertion = expect(promise).rejects.toThrow('ComfyUI job timed out');

      await vi.advanceTimersByTimeAsync(600_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('surfaces the HTTP failure from the prompt call', async () => {
    installFetch(() => jsonResponse({}, 500, 'Internal Server Error'));

    await expect(new ComfyUIAdapter(ENDPOINT).textToImage('sd.safetensors', 'a cat', null, params)).rejects.toThrow(
      'HTTP 500: Internal Server Error',
    );
  });

  it('uploads a base64 data URL before running an image-to-image job', async () => {
    const fetchMock = stubRun();

    await new ComfyUIAdapter(ENDPOINT).imageToImage(
      'sd.safetensors',
      'restyle',
      null,
      'data:image/png;base64,AAAA',
      params,
    );

    const upload = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/upload/image'));
    expect(upload).toBeDefined();
    expect((upload?.[1] as RequestInit).method).toBe('POST');
  });

  it('downloads an http reference image before uploading it', async () => {
    const fetchMock = stubRun();

    await new ComfyUIAdapter(ENDPOINT).imageToImage(
      'sd.safetensors',
      'restyle',
      null,
      'http://images.test/a.png',
      params,
    );

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('http://images.test/a.png');
    expect(urls.some((url) => url.endsWith('/upload/image'))).toBe(true);
  });

  it('skips the upload when the reference is already a ComfyUI filename', async () => {
    const fetchMock = stubRun();

    await new ComfyUIAdapter(ENDPOINT).imageToImage('sd.safetensors', 'restyle', null, 'already-there.png', params);

    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.endsWith('/upload/image'))).toBe(
      false,
    );
  });

  it('fails when the upload is rejected', async () => {
    installFetch((url) => (url.endsWith('/upload/image') ? jsonResponse({}, 413) : jsonResponse({ prompt_id: 'p1' })));

    await expect(
      new ComfyUIAdapter(ENDPOINT).imageToImage(
        'sd.safetensors',
        'restyle',
        null,
        'data:image/png;base64,AAAA',
        params,
      ),
    ).rejects.toThrow('Failed to upload image to ComfyUI: HTTP 413');
  });
});

describe('video generation', () => {
  const WAN = 'wan2.2_ti2v_5B.safetensors';
  const videoParams = { seed: 7 } as Parameters<ComfyUIAdapter['textToVideo']>[2];

  /** A Wan-equipped ComfyUI whose first run returns one saved clip. */
  function stubVideoRun(loaders: { clips?: string[]; vaes?: string[] } = {}) {
    return installFetch((url) => {
      if (url.includes('/object_info/UNETLoader')) return jsonResponse(objectInfo('UNETLoader', 'unet_name', [WAN]));
      if (url.includes('/object_info/CLIPLoader')) {
        return jsonResponse(objectInfo('CLIPLoader', 'clip_name', loaders.clips ?? ['umt5.safetensors']));
      }
      if (url.includes('/object_info/VAELoader')) {
        return jsonResponse(objectInfo('VAELoader', 'vae_name', loaders.vaes ?? ['wan_vae.safetensors']));
      }
      if (url.includes('/object_info/')) return jsonResponse({});
      if (url.endsWith('/prompt')) return jsonResponse({ prompt_id: 'v1' });
      if (url.includes('/history/v1')) {
        return jsonResponse({
          v1: { outputs: { '9': { videos: [{ filename: 'clip.mp4', subfolder: '', type: 'output' }] } } },
        });
      }
      return jsonResponse({}, 404);
    });
  }

  it('runs a text-to-video job and returns the persisted clip', async () => {
    stubVideoRun();

    const result = await new ComfyUIAdapter(ENDPOINT).textToVideo(WAN, 'a kite', videoParams);

    expect(result.videoFile).toBe(`${ENDPOINT}/view?filename=clip.mp4&subfolder=&type=output`);
    expect(result.frames).toBeGreaterThan(0);
    expect(result.duration).toBeGreaterThan(0);
  });

  it('reports a video model ComfyUI does not have', async () => {
    stubVideoRun();

    await expect(new ComfyUIAdapter(ENDPOINT).textToVideo('absent.safetensors', 'a kite', videoParams)).rejects.toThrow(
      'Video model not found in ComfyUI: absent.safetensors',
    );
  });

  it('reports a video model that is missing its Wan dependencies', async () => {
    // The unet is installed but no CLIP or VAE is, so the graph could not be built.
    installFetch((url) => {
      if (url.includes('/object_info/UNETLoader')) return jsonResponse(objectInfo('UNETLoader', 'unet_name', [WAN]));
      if (url.includes('/object_info/')) return jsonResponse({});
      return jsonResponse({}, 404);
    });

    await expect(new ComfyUIAdapter(ENDPOINT).textToVideo(WAN, 'a kite', videoParams)).rejects.toThrow(
      'missing Wan dependencies',
    );
  });

  it('fails when the run produced no video', async () => {
    vi.useFakeTimers();
    try {
      installFetch((url) => {
        if (url.includes('/object_info/UNETLoader')) return jsonResponse(objectInfo('UNETLoader', 'unet_name', [WAN]));
        if (url.includes('/object_info/CLIPLoader')) {
          return jsonResponse(objectInfo('CLIPLoader', 'clip_name', ['umt5.safetensors']));
        }
        if (url.includes('/object_info/VAELoader')) {
          return jsonResponse(objectInfo('VAELoader', 'vae_name', ['wan_vae.safetensors']));
        }
        if (url.includes('/object_info/')) return jsonResponse({});
        if (url.endsWith('/prompt')) return jsonResponse({ prompt_id: 'v1' });
        if (url.includes('/history/v1')) return jsonResponse({ v1: { outputs: { '9': { images: [] } } } });
        return jsonResponse({}, 404);
      });

      const promise = new ComfyUIAdapter(ENDPOINT).textToVideo(WAN, 'a kite', videoParams);
      const assertion = expect(promise).rejects.toThrow('ComfyUI job timed out');

      await vi.advanceTimersByTimeAsync(900_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
