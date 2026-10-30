import { v4 as uuidv4 } from 'uuid';
import type {
  AudioParams,
  ChatMessage,
  GenerationTokenUsage,
  ImageGenerationParams,
  Model,
  Model3DGenerationParams,
  RuntimeType,
  StudioAudioSpeechRequest,
  StudioAudioTranscriptionRequest,
  StudioResponse,
  StudioResponseContent,
  StudioResponseInputItem,
  StudioResponseOutputItem,
  StudioResponseRequest,
  TextGenerationParams,
  VideoGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from './adapters/index.js';
import type { ImageAdapter, TextAdapter, VideoAdapter, Model3DAdapter } from './adapters/base.js';
import type { CloudAdapterRegistry } from './adapters/cloud/index.js';
import type { CloudProvider } from '@lofiaistudio/shared';
import { CLOUD_PROVIDERS } from '@lofiaistudio/shared';
import { responseSpeech, responseTranscription } from '@lofiaistudio/shared';
import { resolveSttModel, resolveTtsModel } from './routes/api/modelResolver.js';

/**
 * A request this server understood and refused, with the status it deserves.
 *
 * `fail()` defaults to **500**, which is right for an unexpected throw and wrong for everything the
 * caller got wrong: an unknown model id used to read as a server fault in the log and in the client.
 * A route that catches one of these answers with `error.status` (see `routes/api/context.ts`), which is
 * why a model nothing serves is a `404` and a runtime that is not running is a `503`.
 */
export class StudioRequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 501 | 503,
  ) {
    super(message);
    this.name = 'StudioRequestError';
  }
}

type RunOptions = {
  onTextDelta?: (delta: string) => void;
  /** Reported token counts, forwarded for callers that record usage themselves. */
  onUsage?: (usage: GenerationTokenUsage) => void;
};

// Local result shapes (structurally identical to the shared package types).
// Declared locally to keep responses.ts self-contained and avoid cross-package
// resolution surprises in the server build.

function now(): string {
  return new Date().toISOString();
}

/**
 * Explicit cloud opt-in for a request.
 *
 * `provider` is the canonical field, but the audio endpoints carry the choice in
 * `runtime` (their schema validates it as any provider id), so both are honoured —
 * and only when the value actually names a cloud provider. A local request never
 * falls through to cloud implicitly.
 */
function cloudProviderFromRequest(request: StudioResponseRequest): CloudProvider | undefined {
  for (const candidate of [request.provider, request.runtime]) {
    if (typeof candidate !== 'string' || candidate === 'local') continue;
    if (Object.prototype.hasOwnProperty.call(CLOUD_PROVIDERS, candidate)) return candidate as CloudProvider;
  }
  return undefined;
}

function responseBase(
  request: StudioResponseRequest,
  output: StudioResponseOutputItem[],
  usage?: GenerationTokenUsage,
  runtimeOverride?: RuntimeType,
): StudioResponse {
  return {
    id: uuidv4(),
    object: 'response',
    createdAt: now(),
    model: request.model,
    status: 'completed',
    output,
    outputText: output
      .flatMap((item) =>
        item.type === 'message' ? item.content.map((part: { type: string; text?: string }) => part.text ?? '') : [],
      )
      .join(''),
    provider: request.provider ?? 'local',
    runtime: runtimeOverride ?? request.runtime ?? request.providerOptions?.localai?.runtime,
    modality: request.modality ?? request.providerOptions?.localai?.modality,
    // Absent when the runtime did not report counts — not zero.
    ...(usage
      ? {
          usage: {
            ...(usage.prompt !== undefined ? { prompt_tokens: usage.prompt } : {}),
            ...(usage.completion !== undefined ? { completion_tokens: usage.completion } : {}),
            ...(usage.total !== undefined ? { total_tokens: usage.total } : {}),
          },
        }
      : {}),
  };
}

function textParams(request: StudioResponseRequest): TextGenerationParams {
  return {
    temperature: request.temperature ?? request.providerOptions?.localai?.text?.temperature,
    topP: request.topP ?? request.providerOptions?.localai?.text?.topP,
    maxTokens: request.maxOutputTokens ?? request.providerOptions?.localai?.text?.maxTokens,
    seed: request.seed ?? request.providerOptions?.localai?.text?.seed,
    topK: request.providerOptions?.localai?.text?.topK,
    repeatPenalty: request.providerOptions?.localai?.text?.repeatPenalty,
    stop: request.providerOptions?.localai?.text?.stop,
  };
}

function contentText(content: string | StudioResponseContent[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((part) => part.type === 'input_text')
    .map((part) => part.text)
    .join('\n');
}

function contentImage(content: string | StudioResponseContent[]): string | undefined {
  if (typeof content === 'string') return undefined;
  return content.find((part) => part.type === 'input_image')?.imageUrl;
}

function inputItems(input: StudioResponseRequest['input']): StudioResponseInputItem[] {
  return typeof input === 'string' ? [{ type: 'message', role: 'user', content: input }] : input;
}

function promptFromRequest(request: StudioResponseRequest): string {
  if (typeof request.input === 'string') return request.input;
  const lastMessage = [...request.input].reverse().find((item) => item.type === 'message' && item.role !== 'system');
  return lastMessage?.type === 'message' ? contentText(lastMessage.content) : '';
}

function referenceImageFromRequest(request: StudioResponseRequest): string | undefined {
  if (request.providerOptions?.localai?.referenceImage) return request.providerOptions.localai.referenceImage;
  if (typeof request.input === 'string') return undefined;
  const lastMessage = [...request.input]
    .reverse()
    .find((item) => item.type === 'message' && contentImage(item.content));
  return lastMessage?.type === 'message' ? contentImage(lastMessage.content) : undefined;
}

function messagesFromRequest(request: StudioResponseRequest): ChatMessage[] {
  const items = inputItems(request.input).filter((item) => item.type === 'message');
  const messages = items
    .filter(
      (item): item is StudioResponseInputItem & { role: 'system' | 'user' | 'assistant' } =>
        item.role === 'system' || item.role === 'user' || item.role === 'assistant',
    )
    .map((item): ChatMessage => ({
      id: item.id ?? uuidv4(),
      role: item.role,
      content: contentText(item.content),
      timestamp: new Date(),
    }));

  if (request.instructions) {
    return [
      {
        id: 'instructions',
        role: 'system',
        content: request.instructions,
        timestamp: new Date(),
      },
      ...messages,
    ];
  }

  return messages;
}

async function findModel(
  adapterRegistry: AdapterRegistry,
  modelId: string,
  modality: Model['modality'],
  runtime?: RuntimeType,
) {
  const direct = await adapterRegistry.findModel(modelId, runtime);
  if (direct && direct.model.modality === modality) return direct;

  if (runtime) return undefined;

  // ponytail: fallback is an O(n) scan over local adapters; upgrade to indexed registry if model counts get large.
  for (const adapter of adapterRegistry.getAll()) {
    if (!adapter.getSupportedModalities().includes(modality)) continue;
    const model = (await adapter.getModels()).find(
      (entry) => entry.modality === modality && (!modelId || entry.id === modelId),
    );
    if (model) return { adapter, model };
  }

  return undefined;
}

export async function runStudioResponse(
  adapterRegistry: AdapterRegistry,
  request: StudioResponseRequest,
  options: RunOptions = {},
  cloudAdapterRegistry?: CloudAdapterRegistry,
): Promise<StudioResponse> {
  const modality = request.modality ?? request.providerOptions?.localai?.modality ?? 'text';
  const runtime = request.runtime ?? request.providerOptions?.localai?.runtime;

  if (modality === 'text') {
    // Explicit cloud opt-in (request.provider set to a non-local provider).
    const provider =
      typeof request.provider === 'string' && request.provider !== 'local'
        ? (request.provider as CloudProvider)
        : undefined;
    if (provider && cloudAdapterRegistry) {
      const cloud = cloudAdapterRegistry.get(provider);
      if (cloud && cloud.supportedModalities.includes('text')) {
        const operation = request.providerOptions?.localai?.operation;
        let usage: GenerationTokenUsage | undefined;
        const collect = (value: GenerationTokenUsage) => {
          usage = value;
          options.onUsage?.(value);
        };
        const text =
          operation === 'completion' || typeof request.input === 'string'
            ? await cloud.complete(
                request.model,
                promptFromRequest(request),
                textParams(request),
                options.onTextDelta,
                collect,
              )
            : await cloud.chat(
                request.model,
                messagesFromRequest(request),
                textParams(request),
                options.onTextDelta,
                collect,
              );

        return responseBase(
          request,
          [
            {
              type: 'message',
              id: uuidv4(),
              role: 'assistant',
              content: [{ type: 'output_text', text }],
            },
          ],
          usage,
        );
      }
    }

    // Local-first: resolve through the adapter registry (built-in llama.cpp
    // preferred, then Ollama, ...) — never falls through to cloud implicitly.
    const match = await findModel(adapterRegistry, request.model, 'text', runtime);
    if (!match) throw new StudioRequestError(`Text model not found: ${request.model}`, 404);
    if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

    const adapter = match.adapter as TextAdapter;
    const operation = request.providerOptions?.localai?.operation;
    let usage: GenerationTokenUsage | undefined;
    const collect = (value: GenerationTokenUsage) => {
      usage = value;
      options.onUsage?.(value);
    };
    const text =
      operation === 'completion' || typeof request.input === 'string'
        ? await adapter.complete(
            match.model.id,
            promptFromRequest(request),
            textParams(request),
            options.onTextDelta,
            collect,
          )
        : await adapter.chat(
            match.model.id,
            messagesFromRequest(request),
            textParams(request),
            options.onTextDelta,
            collect,
          );

    return responseBase(
      request,
      [
        {
          type: 'message',
          id: uuidv4(),
          role: 'assistant',
          content: [{ type: 'output_text', text }],
        },
      ],
      usage,
    );
  }

  if (modality === 'image') {
    // Cloud opt-in first, exactly as for text and video. Without this the Stability AI adapter
    // was registered and unreachable: every image request went to a local runtime, so the
    // catalogue's image provider had no route to the panel.
    const provider = cloudProviderFromRequest(request);
    const cloud = provider && cloudAdapterRegistry ? cloudAdapterRegistry.get(provider) : undefined;
    if (cloud?.textToImage) {
      const cloudParams = (request.providerOptions?.localai?.image ?? {}) as ImageGenerationParams;
      const cloudResult = await cloud.textToImage(
        request.model,
        promptFromRequest(request),
        request.providerOptions?.localai?.negativePrompt ?? null,
        cloudParams,
      );

      return responseBase(
        request,
        cloudResult.images.map((image, index) => ({
          type: 'image_generation_call',
          id: uuidv4(),
          result: image,
          seed: cloudResult.seeds[index],
        })),
      );
    }

    const match = await findModel(adapterRegistry, request.model, 'image', runtime);
    if (!match) throw new StudioRequestError(`Image model not found: ${request.model}`, 404);
    if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

    const adapter = match.adapter as ImageAdapter;
    const prompt = promptFromRequest(request);
    const referenceImage = referenceImageFromRequest(request);
    const params = request.providerOptions?.localai?.image ?? {};
    const negativePrompt = request.providerOptions?.localai?.negativePrompt ?? null;
    const result = referenceImage
      ? await adapter.imageToImage(
          match.model.id,
          prompt,
          negativePrompt,
          referenceImage,
          params as ImageGenerationParams,
        )
      : await adapter.textToImage(match.model.id, prompt, negativePrompt, params as ImageGenerationParams);

    return responseBase(
      request,
      result.images.map((image, index) => ({
        type: 'image_generation_call',
        id: uuidv4(),
        result: image,
        seed: result.seeds[index],
      })),
      undefined,
      match.model.runtime,
    );
  }

  if (modality === 'video') {
    // Cloud opt-in first: a provider that offers video wins, exactly as for text and
    // images. Nothing in the catalog implements these yet, so the branch is inert
    // today — but the route no longer needs rewriting when one does.
    const provider = cloudProviderFromRequest(request);
    if (provider && cloudAdapterRegistry) {
      const cloud = cloudAdapterRegistry.get(provider);
      const cloudParams = (request.providerOptions?.localai?.video ?? {}) as VideoGenerationParams;
      const cloudNegative = request.providerOptions?.localai?.negativePrompt ?? null;
      const cloudReference = referenceImageFromRequest(request);
      const method = cloudReference ? cloud?.imageToVideo : cloud?.textToVideo;
      if (cloud && method) {
        const result = cloudReference
          ? await cloud.imageToVideo!(
              request.model,
              promptFromRequest(request),
              cloudNegative,
              cloudReference,
              cloudParams,
            )
          : await cloud.textToVideo!(request.model, promptFromRequest(request), cloudNegative, cloudParams);
        return responseBase(request, [
          {
            type: 'output_video',
            id: uuidv4(),
            videoFile: result.videoFile,
            duration: result.duration,
            frames: result.frames,
          },
        ]);
      }
      throw new StudioRequestError(`Provider '${provider}' does not support video generation`, 400);
    }

    const match = await findModel(adapterRegistry, request.model, 'video', runtime);
    if (!match) throw new StudioRequestError(`Video model not found: ${request.model}`, 404);
    if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

    const adapter = match.adapter as VideoAdapter;
    const prompt = promptFromRequest(request);
    const referenceImage = referenceImageFromRequest(request);
    const params = request.providerOptions?.localai?.video ?? {};
    const negativePrompt = request.providerOptions?.localai?.negativePrompt ?? null;
    const result = referenceImage
      ? await adapter.imageToVideo(
          match.model.id,
          prompt,
          negativePrompt,
          referenceImage,
          params as VideoGenerationParams,
        )
      : await adapter.textToVideo(match.model.id, prompt, params as VideoGenerationParams, negativePrompt);

    return responseBase(
      request,
      [
        {
          type: 'output_video',
          id: uuidv4(),
          videoFile: result.videoFile,
          duration: result.duration,
          frames: result.frames,
        },
      ],
      undefined,
      match.model.runtime,
    );
  }

  if (modality === '3d') {
    const match = await findModel(adapterRegistry, request.model, '3d', runtime);
    if (!match) throw new StudioRequestError(`3D model not found: ${request.model}`, 404);
    if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

    const adapter = match.adapter as Model3DAdapter;
    const prompt = promptFromRequest(request);
    const referenceImage = referenceImageFromRequest(request);
    const params = (request.providerOptions?.localai?.model3d ?? {}) as Model3DGenerationParams;
    const negativePrompt = request.providerOptions?.localai?.negativePrompt ?? null;
    const result = referenceImage
      ? await adapter.imageTo3D(match.model.id, prompt, negativePrompt, referenceImage, params)
      : await adapter.textTo3D(match.model.id, prompt, negativePrompt, params);

    return responseBase(
      request,
      result.modelFiles.map((modelFile, index) => ({
        type: '3d_generation_call',
        id: uuidv4(),
        result: modelFile,
        seed: result.seeds[index],
      })),
      undefined,
      match.model.runtime,
    );
  }

  if (modality === 'audio') {
    return runAudio(adapterRegistry, request, cloudAdapterRegistry);
  }

  throw new StudioRequestError(`Responses do not handle ${modality} requests yet.`, 501);
}

/**
 * Audio dispatch, shared by `POST /api/responses` and the STT/TTS routes.
 *
 * The payload rides in `providerOptions.localai.audio` — a base64 `file` for
 * transcription, `text` for speech — because the response envelope's `input` carries
 * text and images only, and the audio endpoints have always taken raw audio.
 */
async function runAudio(
  adapterRegistry: AdapterRegistry,
  request: StudioResponseRequest,
  cloudAdapterRegistry?: CloudAdapterRegistry,
): Promise<StudioResponse> {
  const audio = (request.providerOptions?.localai?.audio ?? {}) as {
    file?: string;
    text?: string;
    language?: string;
    translate?: boolean;
    speed?: number;
    pitch?: number;
    outputFormat?: string;
    voice?: string;
  };
  const speech = request.providerOptions?.localai?.operation === 'speech';
  const runtime = request.runtime ?? request.providerOptions?.localai?.runtime;

  const provider = cloudProviderFromRequest(request);
  if (provider && cloudAdapterRegistry) {
    const cloud = cloudAdapterRegistry.get(provider);
    const supported = speech ? cloud?.synthesize : cloud?.transcribe;
    if (cloud && supported) {
      if (speech) {
        const result = await cloud.synthesize!(request.model, String(audio.text ?? ''), {
          ...defined('speed', audio.speed),
          ...defined('pitch', audio.pitch),
          ...defined('outputFormat', audio.outputFormat),
          ...defined('voice', audio.voice),
        });
        return responseBase(request, [{ type: 'audio_speech', id: uuidv4(), data: result.audioData }]);
      }
      const result = await cloud.transcribe!(request.model, String(audio.file ?? ''), {
        ...defined('language', audio.language),
        ...defined('translate', audio.translate),
      });
      return responseBase(request, [{ type: 'audio_transcription', id: uuidv4(), text: result.text }]);
    }
    throw new StudioRequestError(
      `Provider '${provider}' does not support ${speech ? 'text-to-speech' : 'speech-to-text'}`,
      400,
    );
  }

  if (speech) {
    const match = await resolveTtsModel(adapterRegistry, request.model, runtime);
    if (!match) throw new StudioRequestError(`Audio TTS model not found: ${request.model}`, 404);
    if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

    const audioFile = await match.adapter.synthesize(match.model.id, String(audio.text ?? ''), {
      ...defined('speed', audio.speed),
      ...defined('pitch', audio.pitch),
      ...defined('outputFormat', (audio.outputFormat ?? 'wav') as AudioParams['outputFormat']),
    });
    return responseBase(request, [{ type: 'audio_speech', id: uuidv4(), audioFile }]);
  }

  const match = await resolveSttModel(adapterRegistry, request.model, runtime);
  if (!match) throw new StudioRequestError(`Audio STT model not found: ${request.model}`, 404);
  if (!match.adapter.isConnected()) throw new StudioRequestError(`${match.model.runtime} adapter not connected`, 503);

  const text = await match.adapter.transcribe(match.model.id, String(audio.file ?? ''), {
    ...defined('language', audio.language),
    ...defined('translate', audio.translate),
  });
  return responseBase(request, [{ type: 'audio_transcription', id: uuidv4(), text }]);
}

export async function runStudioAudioTranscription(
  adapterRegistry: AdapterRegistry,
  request: StudioAudioTranscriptionRequest,
  cloudAdapterRegistry?: CloudAdapterRegistry,
) {
  const response = await runAudio(
    adapterRegistry,
    {
      model: request.model,
      input: '',
      ...defined('runtime', request.runtime),
      // The audio request's `runtime` doubles as the provider choice (it is validated
      // as any provider id), which is what makes the cloud opt-in work here.
      provider: request.runtime ?? 'local',
      modality: 'audio',
      providerOptions: {
        localai: {
          modality: 'audio' as const,
          operation: 'transcription' as const,
          ...defined('runtime', request.runtime),
          audio: {
            file: request.file,
            ...defined('language', request.language),
            ...defined('translate', request.translate),
          },
        },
      },
    },
    cloudAdapterRegistry,
  );

  const { text, duration } = responseTranscription(response);
  return { type: 'audio_transcription' as const, text, duration };
}

export async function runStudioAudioSpeech(
  adapterRegistry: AdapterRegistry,
  request: StudioAudioSpeechRequest,
  cloudAdapterRegistry?: CloudAdapterRegistry,
) {
  const response = await runAudio(
    adapterRegistry,
    {
      model: request.model,
      input: '',
      ...defined('runtime', request.runtime),
      // See the transcription wrapper: `runtime` is the provider choice here.
      provider: request.runtime ?? 'local',
      modality: 'audio',
      providerOptions: {
        localai: {
          modality: 'audio' as const,
          operation: 'speech' as const,
          ...defined('runtime', request.runtime),
          audio: {
            text: request.input,
            ...defined('speed', request.speed),
            ...defined('pitch', request.pitch),
            ...defined('outputFormat', request.responseFormat),
          },
        },
      },
    },
    cloudAdapterRegistry,
  );

  const speech = responseSpeech(response);
  return { type: 'audio_speech' as const, audioFile: speech?.audioFile ?? '', duration: speech?.duration ?? 0 };
}
