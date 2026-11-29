import { describe, expect, it, vi } from 'vitest';
import type { CloudProvider, StudioResponseRequest } from '@lofiaistudio/shared';
import { runStudioAudioSpeech, runStudioAudioTranscription, runStudioResponse } from './responses.js';

/**
 * Tests for the Studio response dispatch.
 *
 * It was at 55% — 76 uncovered statements. The route suites reach it for images and 3D (they
 * run the real converters), and nothing covered the rest: the content/input helpers, the
 * text chat-vs-completion choice, the **video** and **audio** paths, and the two audio
 * wrappers the STT/TTS routes use. It is the one place every generation route funnels
 * through, so its refusals are the ones a caller actually sees.
 *
 * Both registries are arguments, so the fakes here are small and nothing touches a runtime.
 */

/** A model row. */
function model(id: string, modality: string, runtime = 'ollama') {
  return { id, name: id, modality, status: 'loaded', runtime };
}

/** An adapter that answers whatever modality it is built for. */
function adapter(type: string, modalities: string[], models: unknown[], methods: Record<string, unknown> = {}) {
  return {
    type,
    endpoint: `http://${type}.test`,
    isConnected: () => true,
    getSupportedModalities: () => modalities,
    getModels: async () => models,
    ...methods,
  };
}

/** A registry in the shape `AdapterRegistry` exposes: runtime-scoped, then a scan. */
function registryFor(...adapters: Array<ReturnType<typeof adapter>>) {
  return {
    findModel: async (modelId: string, runtime?: string, modality?: string) => {
      for (const entry of adapters) {
        if (runtime && entry.type !== runtime) continue;
        const found = (await entry.getModels()).find(
          (candidate: { id: string; modality?: string }) =>
            candidate.id === modelId && (!modality || candidate.modality === modality),
        );
        if (found) return { adapter: entry, model: found };
      }
      return undefined;
    },
    getAll: () => adapters,
  };
}

/** A cloud registry holding one provider. */
function cloudRegistry(provider: CloudProvider, methods: Record<string, unknown>) {
  return {
    get: (id: string) =>
      id === provider
        ? { provider, name: provider, supportedModalities: [], validateConnection: async () => true, ...methods }
        : undefined,
  };
}

/** A request, with sensible defaults. */
function request(overrides: Partial<StudioResponseRequest> = {}): StudioResponseRequest {
  return { model: 'm1', input: 'hello', ...overrides } as StudioResponseRequest;
}

/** The text a response carries. */
function outputText(response: { outputText?: string }) {
  return response.outputText;
}

describe('runStudioResponse — text', () => {
  it('completes from a string input, forwarding the delta and usage listeners', async () => {
    const complete = vi.fn(async (_id, _prompt, _params, onDelta, onUsage) => {
      (onDelta as (token: string) => void)?.('tok');
      (onUsage as (usage: unknown) => void)?.({ prompt: 3, completion: 4, total: 7 });
      return 'completion reply';
    });
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { complete, chat: vi.fn() });
    const deltas: string[] = [];
    const usages: unknown[] = [];

    const response = await runStudioResponse(registryFor(text) as never, request(), {
      onTextDelta: (delta) => deltas.push(delta),
      onUsage: (usage) => usages.push(usage),
    });

    expect(outputText(response)).toBe('completion reply');
    expect(deltas).toEqual(['tok']);
    expect(usages).toEqual([{ prompt: 3, completion: 4, total: 7 }]);
    // A string input is a completion, not a chat.
    expect(complete).toHaveBeenCalledWith(
      'm1',
      'hello',
      expect.any(Object),
      expect.any(Function),
      expect.any(Function),
    );
    expect(response.usage).toEqual({ prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 });
  });

  it('chats when the input is a message array, prepending the instructions', async () => {
    const chat = vi.fn(async () => 'chat reply');
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { chat, complete: vi.fn() });

    const response = await runStudioResponse(
      registryFor(text) as never,
      request({
        input: [
          { type: 'message', role: 'user', content: 'first' },
          { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'second' }] },
        ],
        instructions: 'be brief',
      } as never),
    );

    expect(outputText(response)).toBe('chat reply');
    const messages = chat.mock.calls[0]?.[1] as Array<{ role: string; content: string }>;
    expect(messages[0]).toMatchObject({ role: 'system', content: 'be brief' });
    // Array content is joined, and only the `input_text` parts count.
    expect(messages.map((message) => message.content)).toEqual(['be brief', 'first', 'second']);
  });

  it('uses the completion path when the operation says so, even for an array input', async () => {
    const complete = vi.fn(async () => 'completion reply');
    const chat = vi.fn();
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { complete, chat });

    await runStudioResponse(
      registryFor(text) as never,
      request({
        input: [
          { type: 'message', role: 'user', content: 'ask' },
          { type: 'message', role: 'assistant', content: 'answered' },
        ],
        providerOptions: { localai: { operation: 'completion' } },
      } as never),
    );

    expect(chat).not.toHaveBeenCalled();
    // The prompt is the last non-system message.
    expect(complete.mock.calls[0]?.[1]).toBe('answered');
  });

  it('refuses a missing or disconnected text model', async () => {
    const empty = registryFor(adapter('ollama', ['text'], []));

    await expect(runStudioResponse(empty as never, request())).rejects.toThrow('Text model not found: m1');

    const offline = adapter('ollama', ['text'], [model('m1', 'text')], {
      isConnected: () => false,
      complete: vi.fn(),
      chat: vi.fn(),
    });
    await expect(runStudioResponse(registryFor(offline) as never, request())).rejects.toThrow(
      'ollama adapter not connected',
    );
  });

  it('scans every adapter when no runtime was named', async () => {
    // The id collides across modalities: the direct lookup returns the image model, so
    // the modality check fails and the scan has to find the text one.
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')]);
    const text = adapter('llama-cpp', ['text'], [model('m1', 'text', 'llama-cpp')], {
      complete: vi.fn(async () => 'from llama.cpp'),
      chat: vi.fn(),
    });

    const response = await runStudioResponse(registryFor(images, text) as never, request());

    expect(outputText(response)).toBe('from llama.cpp');
  });

  it('does not scan other runtimes once one is named', async () => {
    // `runtime` is a constraint, not a hint: a miss inside it is a miss, so the
    // same-named model on another runtime is not borrowed.
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')]);
    const text = adapter('llama-cpp', ['text'], [model('m1', 'text', 'llama-cpp')], {
      complete: vi.fn(async () => 'from llama.cpp'),
      chat: vi.fn(),
    });

    await expect(
      runStudioResponse(registryFor(images, text) as never, request({ runtime: 'comfyui' } as never)),
    ).rejects.toThrow('Text model not found: m1');
  });

  it('does not fall through to cloud without an explicit provider', async () => {
    // A local request must never reach a cloud adapter implicitly.
    const cloud = cloudRegistry('openai', { complete: vi.fn(async () => 'cloud reply') });
    const local = adapter('ollama', ['text'], [model('m1', 'text')], {
      complete: vi.fn(async () => 'local reply'),
      chat: vi.fn(),
    });

    const response = await runStudioResponse(registryFor(local) as never, request(), {}, cloud as never);

    expect(outputText(response)).toBe('local reply');
  });

  it('uses a cloud provider for text when one is named', async () => {
    const complete = vi.fn(async (_id, _prompt, _params, onDelta, onUsage) => {
      (onDelta as (token: string) => void)?.('cloud tok');
      (onUsage as (usage: unknown) => void)?.({ prompt: 11, completion: 2, total: 13 });
      return 'cloud reply';
    });
    const cloud = cloudRegistry('openai', { complete, supportedModalities: ['text'] });
    const deltas: string[] = [];
    const usages: unknown[] = [];

    const response = await runStudioResponse(
      registryFor() as never,
      request({ provider: 'openai' } as never),
      { onTextDelta: (delta) => deltas.push(delta), onUsage: (usage) => usages.push(usage) },
      cloud as never,
    );

    expect(outputText(response)).toBe('cloud reply');
    expect(response.provider).toBe('openai');
    // Cloud usage is collected and forwarded just as the local path does.
    expect(deltas).toEqual(['cloud tok']);
    expect(usages).toEqual([{ prompt: 11, completion: 2, total: 13 }]);
    expect(response.usage).toEqual({ prompt_tokens: 11, completion_tokens: 2, total_tokens: 13 });
  });

  it('chats through a cloud provider for a message array', async () => {
    const chat = vi.fn(async () => 'cloud chat');
    const cloud = cloudRegistry('openai', { chat, supportedModalities: ['text'] });

    const response = await runStudioResponse(
      registryFor() as never,
      request({ provider: 'openai', input: [{ type: 'message', role: 'user', content: 'hi' }] } as never),
      {},
      cloud as never,
    );

    expect(outputText(response)).toBe('cloud chat');
    expect(chat).toHaveBeenCalled();
  });

  it('falls back to local when the named provider cannot do text', async () => {
    const cloud = cloudRegistry('openai', { supportedModalities: ['image'] });
    const local = adapter('ollama', ['text'], [model('m1', 'text')], {
      complete: vi.fn(async () => 'local reply'),
      chat: vi.fn(),
    });

    const response = await runStudioResponse(
      registryFor(local) as never,
      request({ provider: 'openai' } as never),
      {},
      cloud as never,
    );

    expect(outputText(response)).toBe('local reply');
  });
});

describe('runStudioResponse — image and 3D', () => {
  it('generates through a cloud provider that offers images, when one is named', async () => {
    const textToImage = vi.fn(async () => ({ images: ['cloud.png'], seeds: [11] }));
    const cloud = cloudRegistry('stability-ai', { textToImage, supportedModalities: ['image'] });

    const response = await runStudioResponse(
      registryFor() as never,
      request({ modality: 'image', provider: 'stability-ai', model: 'core' } as never),
      {},
      cloud as never,
    );

    expect(textToImage).toHaveBeenCalledOnce();
    expect(response.output[0]).toMatchObject({ type: 'image_generation_call', result: 'cloud.png', seed: 11 });
    expect(response.provider).toBe('stability-ai');
  });

  it('does not reach a cloud image provider without an explicit request for it', async () => {
    const textToImage = vi.fn(async () => ({ images: ['cloud.png'], seeds: [11] }));
    const cloud = cloudRegistry('stability-ai', { textToImage, supportedModalities: ['image'] });
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      textToImage: vi.fn(async () => ({ images: ['local.png'], seeds: [1] })),
      imageToImage: vi.fn(),
    });

    const response = await runStudioResponse(
      registryFor(images) as never,
      request({ modality: 'image' } as never),
      {},
      cloud as never,
    );

    expect(textToImage).not.toHaveBeenCalled();
    expect(response.output[0]).toMatchObject({ result: 'local.png' });
  });

  it('routes an image request to a cloud provider named as the runtime, which is how the panel sends it', async () => {
    // `imageToResponseRequest` carries `provider: 'local'` and puts the picker's choice in
    // `runtime`, so the cloud id arrives there. A provider that only looked at `provider` would
    // never see it.
    const textToImage = vi.fn(async () => ({ images: ['cloud.png'], seeds: [] }));
    const cloud = cloudRegistry('stability-ai', { textToImage, supportedModalities: ['image'] });

    await runStudioResponse(
      registryFor() as never,
      request({ modality: 'image', runtime: 'stability-ai' } as never),
      {},
      cloud as never,
    );

    expect(textToImage).toHaveBeenCalledOnce();
  });

  it('generates an image and pairs each result with its seed', async () => {
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      textToImage: vi.fn(async () => ({ images: ['a.png', 'b.png'], seeds: [7, 8] })),
      imageToImage: vi.fn(),
    });

    const response = await runStudioResponse(registryFor(images) as never, request({ modality: 'image' } as never));

    expect(response.output).toHaveLength(2);
    expect(response.output[0]).toMatchObject({ type: 'image_generation_call', result: 'a.png', seed: 7 });
    expect(response.output[1]).toMatchObject({ result: 'b.png', seed: 8 });
    expect(response.runtime).toBe('comfyui');
  });

  it('transforms when a reference image rides on the input', async () => {
    const imageToImage = vi.fn(async () => ({ images: ['out.png'], seeds: [1] }));
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      textToImage: vi.fn(),
      imageToImage,
    });

    await runStudioResponse(
      registryFor(images) as never,
      request({
        modality: 'image',
        input: [
          { type: 'message', role: 'user', content: [{ type: 'input_image', imageUrl: 'data:image/png;base64,AA' }] },
        ],
      } as never),
    );

    expect(imageToImage.mock.calls[0]?.[3]).toBe('data:image/png;base64,AA');
  });

  it('prefers a reference image stated in providerOptions', async () => {
    const imageToImage = vi.fn(async () => ({ images: ['out.png'], seeds: [1] }));
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      textToImage: vi.fn(),
      imageToImage,
    });

    await runStudioResponse(
      registryFor(images) as never,
      request({
        modality: 'image',
        providerOptions: { localai: { referenceImage: 'data:image/png;base64,ZZ' } },
      } as never),
    );

    expect(imageToImage.mock.calls[0]?.[3]).toBe('data:image/png;base64,ZZ');
  });

  it('refuses a missing or disconnected image model', async () => {
    await expect(runStudioResponse(registryFor() as never, request({ modality: 'image' } as never))).rejects.toThrow(
      'Image model not found: m1',
    );

    const offline = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      isConnected: () => false,
      textToImage: vi.fn(),
      imageToImage: vi.fn(),
    });
    await expect(
      runStudioResponse(registryFor(offline) as never, request({ modality: 'image' } as never)),
    ).rejects.toThrow('comfyui adapter not connected');
  });

  it('generates a 3D model, text-to-3D and image-to-3D', async () => {
    const textTo3D = vi.fn(async () => ({ modelFiles: ['a.glb'], seeds: [3] }));
    const imageTo3D = vi.fn(async () => ({ modelFiles: ['b.glb'], seeds: [4] }));
    const models = adapter('comfyui', ['3d'], [model('m1', '3d', 'comfyui')], { textTo3D, imageTo3D });

    const response = await runStudioResponse(registryFor(models) as never, request({ modality: '3d' } as never));
    expect(response.output[0]).toMatchObject({ type: '3d_generation_call', result: 'a.glb', seed: 3 });

    await runStudioResponse(
      registryFor(models) as never,
      request({
        modality: '3d',
        input: [
          { type: 'message', role: 'user', content: [{ type: 'input_image', imageUrl: 'data:image/png;base64,AA' }] },
        ],
      } as never),
    );
    expect(imageTo3D).toHaveBeenCalled();
  });

  it('refuses a missing 3D model', async () => {
    await expect(runStudioResponse(registryFor() as never, request({ modality: '3d' } as never))).rejects.toThrow(
      '3D model not found: m1',
    );
  });

  it('resolves the 3D row when ComfyUI lists one file as image and 3D', async () => {
    const textTo3D = vi.fn(async () => ({ modelFiles: ['mesh.glb'], seeds: [7] }));
    const comfy = adapter(
      'comfyui',
      ['image', '3d'],
      [model('hunyuan_3d_v2.1.safetensors', 'image', 'comfyui'), model('hunyuan_3d_v2.1.safetensors', '3d', 'comfyui')],
      { textTo3D },
    );

    const response = await runStudioResponse(
      registryFor(comfy) as never,
      request({ modality: '3d', model: 'hunyuan_3d_v2.1.safetensors', runtime: 'comfyui' } as never),
    );

    expect(textTo3D).toHaveBeenCalledWith('hunyuan_3d_v2.1.safetensors', 'hello', null, expect.any(Object));
    expect(response.output[0]).toMatchObject({ type: '3d_generation_call', result: 'mesh.glb', seed: 7 });
  });
});

describe('runStudioResponse — video', () => {
  it('generates through a cloud provider that offers video', async () => {
    const textToVideo = vi.fn(async () => ({ videoFile: 'clip.mp4', duration: 3, frames: 48 }));
    const cloud = cloudRegistry('openai', { textToVideo });

    const response = await runStudioResponse(
      registryFor() as never,
      request({ modality: 'video', provider: 'openai' } as never),
      {},
      cloud as never,
    );

    expect(response.output[0]).toMatchObject({ type: 'output_video', videoFile: 'clip.mp4', frames: 48 });
    expect(textToVideo).toHaveBeenCalled();
  });

  it('animates a reference image through the cloud provider', async () => {
    const imageToVideo = vi.fn(async () => ({ videoFile: 'clip.mp4', duration: 3, frames: 48 }));
    const cloud = cloudRegistry('openai', { imageToVideo });

    await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'video',
        provider: 'openai',
        providerOptions: { localai: { referenceImage: 'data:image/png;base64,AA' } },
      } as never),
      {},
      cloud as never,
    );

    expect(imageToVideo.mock.calls[0]?.[3]).toBe('data:image/png;base64,AA');
  });

  it('refuses a named provider that cannot do video', async () => {
    const cloud = cloudRegistry('openai', {});

    await expect(
      runStudioResponse(
        registryFor() as never,
        request({ modality: 'video', provider: 'openai' } as never),
        {},
        cloud as never,
      ),
    ).rejects.toThrow("Provider 'openai' does not support video generation");
  });

  it('generates locally, text-to-video and image-to-video', async () => {
    const textToVideo = vi.fn(async () => ({ videoFile: 'local.mp4', duration: 2, frames: 32 }));
    const imageToVideo = vi.fn(async () => ({ videoFile: 'from-image.mp4', duration: 2, frames: 32 }));
    const video = adapter('comfyui', ['video'], [model('m1', 'video', 'comfyui')], { textToVideo, imageToVideo });

    const response = await runStudioResponse(
      registryFor(video) as never,
      request({ modality: 'video', providerOptions: { localai: { negativePrompt: 'blurry' } } } as never),
    );

    expect(response.output[0]).toMatchObject({ videoFile: 'local.mp4' });
    // The local signature carries the negative prompt last, unlike the cloud one.
    expect(textToVideo.mock.calls[0]?.[3]).toBe('blurry');

    await runStudioResponse(
      registryFor(video) as never,
      request({
        modality: 'video',
        input: [
          { type: 'message', role: 'user', content: [{ type: 'input_image', imageUrl: 'data:image/png;base64,AA' }] },
        ],
      } as never),
    );
    expect(imageToVideo).toHaveBeenCalled();
  });

  it('refuses a missing or disconnected video model', async () => {
    await expect(runStudioResponse(registryFor() as never, request({ modality: 'video' } as never))).rejects.toThrow(
      'Video model not found: m1',
    );

    const offline = adapter('comfyui', ['video'], [model('m1', 'video', 'comfyui')], {
      isConnected: () => false,
      textToVideo: vi.fn(),
      imageToVideo: vi.fn(),
    });
    await expect(
      runStudioResponse(registryFor(offline) as never, request({ modality: 'video' } as never)),
    ).rejects.toThrow('comfyui adapter not connected');
  });
});

describe('runStudioResponse — audio', () => {
  /** An audio model row; `type` separates `stt` from `tts`. */
  function audioModel(id: string, type: 'stt' | 'tts', runtime = 'whisper') {
    return { id, name: id, modality: 'audio', type, status: 'loaded', runtime };
  }

  it('transcribes through a cloud provider', async () => {
    const transcribe = vi.fn(async () => ({ text: 'cloud transcript' }));
    const cloud = cloudRegistry('openai', { transcribe });

    const response = await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'audio',
        provider: 'openai',
        providerOptions: { localai: { operation: 'transcription', audio: { file: 'QUJD', language: 'en' } } },
      } as never),
      {},
      cloud as never,
    );

    expect(response.output[0]).toMatchObject({ type: 'audio_transcription', text: 'cloud transcript' });
    expect(transcribe.mock.calls[0]?.[1]).toBe('QUJD');
    expect(transcribe.mock.calls[0]?.[2]).toMatchObject({ language: 'en' });
  });

  it('synthesizes through a cloud provider', async () => {
    const synthesize = vi.fn(async () => ({ audioData: 'BASE64AUDIO' }));
    const cloud = cloudRegistry('openai', { synthesize });

    const response = await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'audio',
        provider: 'openai',
        providerOptions: { localai: { operation: 'speech', audio: { text: 'say this', speed: 1.2 } } },
      } as never),
      {},
      cloud as never,
    );

    expect(response.output[0]).toMatchObject({ type: 'audio_speech', data: 'BASE64AUDIO' });
    expect(synthesize.mock.calls[0]?.[1]).toBe('say this');
    expect(synthesize.mock.calls[0]?.[2]).toMatchObject({ speed: 1.2 });
  });

  it('honours the provider carried in `runtime` for audio', async () => {
    // The audio endpoints validate `runtime` as any provider id, so it doubles as the
    // opt-in there. A request that names a provider this way still reaches the cloud.
    const transcribe = vi.fn(async () => ({ text: 'via runtime' }));
    const cloud = cloudRegistry('openai', { transcribe });

    const response = await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'audio',
        runtime: 'openai',
        providerOptions: { localai: { operation: 'transcription', audio: { file: 'QUJD' } } },
      } as never),
      {},
      cloud as never,
    );

    expect(response.output[0]).toMatchObject({ text: 'via runtime' });
  });

  it('refuses a named provider without the audio capability', async () => {
    const cloud = cloudRegistry('openai', {});

    await expect(
      runStudioResponse(
        registryFor() as never,
        request({
          modality: 'audio',
          provider: 'openai',
          providerOptions: { localai: { operation: 'transcription', audio: { file: 'QUJD' } } },
        } as never),
        {},
        cloud as never,
      ),
    ).rejects.toThrow("Provider 'openai' does not support speech-to-text");

    await expect(
      runStudioResponse(
        registryFor() as never,
        request({
          modality: 'audio',
          provider: 'openai',
          providerOptions: { localai: { operation: 'speech', audio: { text: 'hi' } } },
        } as never),
        {},
        cloud as never,
      ),
    ).rejects.toThrow("Provider 'openai' does not support text-to-speech");
  });

  it('transcribes locally', async () => {
    const transcribe = vi.fn(async () => 'local transcript');
    const audio = adapter('whisper', ['audio'], [audioModel('m1', 'stt')], { transcribe, synthesize: vi.fn() });

    const response = await runStudioResponse(
      registryFor(audio) as never,
      request({
        modality: 'audio',
        providerOptions: { localai: { operation: 'transcription', audio: { file: 'QUJD', translate: true } } },
      } as never),
    );

    expect(response.output[0]).toMatchObject({ type: 'audio_transcription', text: 'local transcript' });
    expect(transcribe.mock.calls[0]?.[2]).toMatchObject({ translate: true });
  });

  it('synthesizes locally, defaulting the output format to wav', async () => {
    const synthesize = vi.fn(async () => 'out.wav');
    const audio = adapter('whisper', ['audio'], [audioModel('m1', 'tts')], { synthesize, transcribe: vi.fn() });

    const response = await runStudioResponse(
      registryFor(audio) as never,
      request({
        modality: 'audio',
        providerOptions: { localai: { operation: 'speech', audio: { text: 'say this', pitch: 2 } } },
      } as never),
    );

    expect(response.output[0]).toMatchObject({ type: 'audio_speech', audioFile: 'out.wav' });
    expect(synthesize.mock.calls[0]?.[2]).toMatchObject({ pitch: 2, outputFormat: 'wav' });
  });

  it('refuses a missing or disconnected audio model', async () => {
    await expect(
      runStudioResponse(
        registryFor() as never,
        request({
          modality: 'audio',
          providerOptions: { localai: { operation: 'speech', audio: { text: 'hi' } } },
        } as never),
      ),
    ).rejects.toThrow('Audio TTS model not found: m1');

    await expect(runStudioResponse(registryFor() as never, request({ modality: 'audio' } as never))).rejects.toThrow(
      'Audio STT model not found: m1',
    );

    const offline = adapter('whisper', ['audio'], [audioModel('m1', 'stt')], {
      isConnected: () => false,
      transcribe: vi.fn(),
      synthesize: vi.fn(),
    });
    await expect(
      runStudioResponse(registryFor(offline) as never, request({ modality: 'audio' } as never)),
    ).rejects.toThrow('whisper adapter not connected');
  });

  it('refuses a modality it does not dispatch', async () => {
    await expect(
      runStudioResponse(registryFor() as never, request({ modality: 'telepathy' } as never)),
    ).rejects.toThrow('Responses do not handle telepathy requests yet.');
  });
});

describe('audio wrappers', () => {
  /** A local STT/TTS adapter. */
  function audioAdapter(type: 'stt' | 'tts', methods: Record<string, unknown>) {
    return {
      type: 'whisper',
      endpoint: 'http://whisper.test',
      isConnected: () => true,
      getSupportedModalities: () => ['audio'],
      getModels: async () => [{ id: 'm1', name: 'm1', modality: 'audio', type, status: 'loaded', runtime: 'whisper' }],
      ...methods,
    };
  }

  it('wraps transcription into the route result shape', async () => {
    const transcribe = vi.fn(async () => 'the transcript');
    const adapterRegistry = registryFor(audioAdapter('stt', { transcribe }));

    const result = await runStudioAudioTranscription(
      adapterRegistry as never,
      { model: 'm1', file: 'QUJD', language: 'en' } as never,
    );

    expect(result).toEqual({ type: 'audio_transcription', text: 'the transcript', duration: 0 });
    expect(transcribe.mock.calls[0]?.[1]).toBe('QUJD');
  });

  it('reaches the cloud from the transcription wrapper when `runtime` names a provider', async () => {
    // `runtime` doubles as the provider choice here — this is what makes the audio
    // endpoints' opt-in work.
    const transcribe = vi.fn(async () => ({ text: 'cloud transcript' }));
    const cloud = cloudRegistry('openai', { transcribe });

    const result = await runStudioAudioTranscription(
      registryFor() as never,
      { model: 'whisper-1', runtime: 'openai', file: 'QUJD' } as never,
      cloud as never,
    );

    expect(result).toEqual({ type: 'audio_transcription', text: 'cloud transcript', duration: 0 });
  });

  it('wraps speech into the route result shape', async () => {
    const synthesize = vi.fn(async () => 'out.wav');
    const adapterRegistry = registryFor(audioAdapter('tts', { synthesize }));

    const result = await runStudioAudioSpeech(
      adapterRegistry as never,
      { model: 'm1', input: 'say this', responseFormat: 'mp3', speed: 1.1 } as never,
    );

    expect(result).toEqual({ type: 'audio_speech', audioFile: 'out.wav', duration: 0 });
    expect(synthesize.mock.calls[0]?.[2]).toMatchObject({ speed: 1.1, outputFormat: 'mp3' });
  });

  it('reaches the cloud from the speech wrapper when `runtime` names a provider', async () => {
    const synthesize = vi.fn(async () => ({ audioData: 'BASE64AUDIO' }));
    const cloud = cloudRegistry('openai', { synthesize });

    const result = await runStudioAudioSpeech(
      registryFor() as never,
      { model: 'tts-1', runtime: 'openai', input: 'say this' } as never,
      cloud as never,
    );

    // The converter maps the cloud's base64 `data` onto `audioFile`, so the wrapper
    // reports it directly — there is no file on disk to name.
    expect(result).toEqual({ type: 'audio_speech', audioFile: 'BASE64AUDIO', duration: 0 });
  });
});

/**
 * Input shapes the routes do not normally produce.
 *
 * These are the arms a sloppy or third-party client can still reach: a `runtime` that is
 * not a provider, a message with no text, a usage report with missing counts, an audio body
 * with no payload. Each is cheap to pin and each was a live branch.
 *
 * Two arms stay uncovered by construction, both noted here rather than "fixed":
 * `inputItems`'s string arm (only `messagesFromRequest` calls it, and that is reached only
 * for an array input) and the `??` defaults in `runStudioAudioSpeech`'s return (every
 * `runAudio` path emits an `audio_speech` item, so `responseSpeech` is never undefined).
 * `responseBase`'s `part.text ?? ''` is the same shape: the server builds every output part
 * itself, always with text.
 */
describe('runStudioResponse — defensive input shapes', () => {
  it('ignores a runtime that is not a provider', async () => {
    // Audio and video read the provider from `runtime`, so a local runtime name has to be
    // recognised as *not* a provider — otherwise a local request would look like an opt-in.
    const transcribe = vi.fn(async () => 'local transcript');
    const stt = { id: 'm1', name: 'm1', modality: 'audio', type: 'stt', status: 'loaded', runtime: 'whisper' };
    const local = registryFor(adapter('whisper', ['audio'], [stt], { transcribe, synthesize: vi.fn() }));

    const response = await runStudioResponse(
      local as never,
      request({
        modality: 'audio',
        runtime: 'whisper',
        providerOptions: { localai: { operation: 'transcription', audio: { file: 'QUJD' } } },
      } as never),
      {},
      cloudRegistry('openai', { transcribe: vi.fn(async () => ({ text: 'cloud' })) }) as never,
    );

    expect(response.output[0]).toMatchObject({ text: 'local transcript' });
    expect(transcribe).toHaveBeenCalled();
  });

  it('treats a content part with no text as empty', async () => {
    const chat = vi.fn(async () => 'ok');
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { chat, complete: vi.fn() });

    await runStudioResponse(
      registryFor(text) as never,
      request({
        input: [
          {
            type: 'message',
            role: 'user',
            content: [
              { type: 'input_text', text: 'kept' },
              { type: 'input_text' },
              { type: 'input_image', imageUrl: 'x' },
            ],
          },
        ],
      } as never),
    );

    // Only `input_text` parts contribute, and a missing `text` contributes nothing.
    expect((chat.mock.calls[0]?.[1] as Array<{ content: string }>)[0]?.content).toBe('kept\n');
  });

  it('carries the assistant role through to the chat', async () => {
    const chat = vi.fn(async () => 'ok');
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { chat, complete: vi.fn() });

    await runStudioResponse(
      registryFor(text) as never,
      request({
        input: [
          { type: 'message', role: 'system', content: 'rules' },
          { type: 'message', role: 'assistant', content: 'earlier reply' },
          { type: 'message', role: 'user', content: 'now this' },
        ],
      } as never),
    );

    expect((chat.mock.calls[0]?.[1] as Array<{ role: string }>).map((message) => message.role)).toEqual([
      'system',
      'assistant',
      'user',
    ]);
  });

  it('omits the counts a runtime did not report', async () => {
    const complete = vi.fn(async (_id, _prompt, _params, _onDelta, onUsage) => {
      (onUsage as (usage: unknown) => void)?.({ prompt: 5 });
      return 'partial usage';
    });
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { complete, chat: vi.fn() });

    const response = await runStudioResponse(registryFor(text) as never, request());

    // Absent counts are omitted, not zeroed.
    expect(response.usage).toEqual({ prompt_tokens: 5 });

    // The other way round: a runtime that reports only what it finished.
    const completionOnly = vi.fn(async (_id, _prompt, _params, _onDelta, onUsage) => {
      (onUsage as (usage: unknown) => void)?.({ completion: 2 });
      return 'completion only';
    });
    const second = adapter('ollama', ['text'], [model('m1', 'text')], {
      complete: completionOnly,
      chat: vi.fn(),
    });

    const secondResponse = await runStudioResponse(registryFor(second) as never, request());

    expect(secondResponse.usage).toEqual({ completion_tokens: 2 });
  });

  it('sends an empty prompt when the input holds only system messages', async () => {
    const complete = vi.fn(async () => 'ok');
    const text = adapter('ollama', ['text'], [model('m1', 'text')], { complete, chat: vi.fn() });

    await runStudioResponse(
      registryFor(text) as never,
      request({
        input: [{ type: 'message', role: 'system', content: 'rules only' }],
        providerOptions: { localai: { operation: 'completion' } },
      } as never),
    );

    expect(complete.mock.calls[0]?.[1]).toBe('');
  });

  it('generates from a plain string message and from a message list with no image', async () => {
    const textToImage = vi.fn(async () => ({ images: ['a.png'], seeds: [1] }));
    const images = adapter('comfyui', ['image'], [model('m1', 'image', 'comfyui')], {
      textToImage,
      imageToImage: vi.fn(),
    });

    await runStudioResponse(
      registryFor(images) as never,
      request({ modality: 'image', input: [{ type: 'message', role: 'user', content: 'a plain string' }] } as never),
    );
    expect(textToImage.mock.calls[0]?.[1]).toBe('a plain string');

    await runStudioResponse(
      registryFor(images) as never,
      request({
        modality: 'image',
        input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'described' }] }],
      } as never),
    );
    // No image anywhere in the input, so it stays a text-to-image call.
    expect(textToImage.mock.calls[1]?.[1]).toBe('described');
  });

  it('refuses a disconnected 3D adapter', async () => {
    const models = adapter('comfyui', ['3d'], [model('m1', '3d', 'comfyui')], {
      isConnected: () => false,
      textTo3D: vi.fn(),
      imageTo3D: vi.fn(),
    });

    await expect(runStudioResponse(registryFor(models) as never, request({ modality: '3d' } as never))).rejects.toThrow(
      'comfyui adapter not connected',
    );
  });

  it('sends an empty payload when an audio body omits its field', async () => {
    const transcribe = vi.fn(async () => 'transcript');
    const synthesize = vi.fn(async () => 'out.wav');
    const stt = { id: 'stt1', name: 'stt1', modality: 'audio', type: 'stt', status: 'loaded', runtime: 'whisper' };
    const tts = { ...stt, id: 'tts1', name: 'tts1', type: 'tts' };
    const local = registryFor(
      adapter('whisper', ['audio'], [stt], { transcribe, synthesize }),
      adapter('whisper', ['audio'], [tts], { transcribe, synthesize }),
    );

    // No `file` for the transcription, no `text` for the speech.
    await runStudioResponse(
      local as never,
      request({ model: 'stt1', modality: 'audio', providerOptions: { localai: { audio: {} } } } as never),
    );
    await runStudioResponse(
      local as never,
      request({
        model: 'tts1',
        modality: 'audio',
        providerOptions: { localai: { operation: 'speech', audio: {} } },
      } as never),
    );

    expect(transcribe.mock.calls[0]?.[1]).toBe('');
    expect(synthesize.mock.calls[0]?.[1]).toBe('');

    const cloudTranscribe = vi.fn(async () => ({ text: 'cloud' }));
    const cloudSynthesize = vi.fn(async () => ({ audioData: 'AAA' }));
    const cloud = cloudRegistry('openai', { transcribe: cloudTranscribe, synthesize: cloudSynthesize });

    await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'audio',
        provider: 'openai',
        providerOptions: { localai: { operation: 'transcription', audio: {} } },
      } as never),
      {},
      cloud as never,
    );
    await runStudioResponse(
      registryFor() as never,
      request({
        modality: 'audio',
        provider: 'openai',
        providerOptions: { localai: { operation: 'speech', audio: {} } },
      } as never),
      {},
      cloud as never,
    );

    expect(cloudTranscribe.mock.calls[0]?.[1]).toBe('');
    expect(cloudSynthesize.mock.calls[0]?.[1]).toBe('');
  });

  it('refuses a disconnected TTS adapter', async () => {
    const tts = { id: 'm1', name: 'm1', modality: 'audio', type: 'tts', status: 'loaded', runtime: 'whisper' };
    const audio = adapter('whisper', ['audio'], [tts], {
      isConnected: () => false,
      transcribe: vi.fn(),
      synthesize: vi.fn(),
    });

    await expect(
      runStudioResponse(
        registryFor(audio) as never,
        request({
          modality: 'audio',
          providerOptions: { localai: { operation: 'speech', audio: { text: 'hi' } } },
        } as never),
      ),
    ).rejects.toThrow('whisper adapter not connected');
  });
});
