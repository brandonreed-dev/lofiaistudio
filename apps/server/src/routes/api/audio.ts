import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { AudioParams, RuntimeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  audioSynthesizeRequestSchema,
  audioTranscribeRequestSchema,
  legacySttRequestSchema,
  legacyTtsRequestSchema,
} from '@lofiaistudio/shared';
import { resolveSttModel, resolveTtsModel } from './modelResolver.js';
import { createApiRouteHelpers } from './context.js';
import { measureUsage, recordUsage } from '../../services/usage/usageRecorder.js';
import { withUsageFields } from '../../services/activity/usageActivity.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import type { CloudProvider } from '@lofiaistudio/shared';

/**
 * Serve an audio request from a cloud provider when one was chosen.
 *
 * `runtime` is validated as *any* provider id (see the request schemas), so a cloud
 * provider selected in the panel arrives in that field. A local runtime id resolves to
 * no cloud adapter and the caller falls through to the local path below. Returns
 * `undefined` when the named provider cannot serve the request.
 */
async function cloudTranscribe(
  cloudAdapterRegistry: CloudAdapterRegistry,
  runtime: string | undefined,
  modelId: string | undefined,
  audioData: string,
  params?: AudioParams,
): Promise<{ text: string; duration: number } | undefined> {
  const cloud = runtime ? cloudAdapterRegistry.get(runtime as CloudProvider) : undefined;
  if (!cloud?.transcribe || !modelId) return undefined;
  const result = await cloud.transcribe(modelId, audioData, {
    ...defined('language', params?.language),
    ...defined('translate', params?.translate),
  });
  // Cloud APIs do not report a duration, so it stays 0 (the panel shows the audio).
  return { text: result.text, duration: 0 };
}

async function cloudSynthesize(
  cloudAdapterRegistry: CloudAdapterRegistry,
  runtime: string | undefined,
  modelId: string | undefined,
  text: string,
  params?: AudioParams,
): Promise<{ audioFile: string; duration: number } | undefined> {
  const cloud = runtime ? cloudAdapterRegistry.get(runtime as CloudProvider) : undefined;
  if (!cloud?.synthesize || !modelId) return undefined;
  const result = await cloud.synthesize(modelId, text, {
    ...defined('speed', params?.speed),
    ...defined('pitch', params?.pitch),
    ...defined('outputFormat', params?.outputFormat),
    ...defined('voice', params?.voice),
  });
  return { audioFile: result.audioData, duration: 0 };
}

/**
 * Audio routes.
 *
 * Mounted at `/audio`, so the public paths are `POST /api/audio/transcribe`
 * and `POST /api/audio/synthesize`. The legacy `POST /api/stt` and
 * `POST /api/tts` endpoints are exported separately via
 * {@link createLegacyAudioRouter} (they live at the root level, not under
 * `/audio`).
 */

export interface AudioRouterDeps {
  adapterRegistry: AdapterRegistry;
  /** Cloud providers, for the explicitly-chosen ones that offer STT/TTS. */
  cloudAdapterRegistry: CloudAdapterRegistry;
}

/**
 * Message for a failed model lookup.
 *
 * When the id exists on a *different* runtime than the one the request named,
 * the UI was showing a provider/model mismatch (a model left selected from
 * before the provider was switched), which happens because the audio Parameters
 * panel keeps the provider and the model in separate pieces of state. Naming the
 * runtime that does own the model turns a bare "not found" — which reads like
 * the download failed — into something actionable.
 */
async function audioModelNotFoundMessage(
  adapterRegistry: AdapterRegistry,
  kind: 'STT' | 'TTS',
  modelId?: string,
  runtime?: RuntimeType,
): Promise<string> {
  if (!modelId) {
    return `No ${kind} model configured — download one in Models → Catalog first`;
  }
  if (runtime) {
    const owner = (await adapterRegistry.findModel(modelId))?.model.runtime;
    if (owner && owner !== runtime) {
      return `Audio ${kind} model '${modelId}' is provided by the ${owner} runtime, not ${runtime} — pick a ${runtime} model in the audio Parameters panel`;
    }
  }
  return `Audio ${kind} model not found: ${modelId}`;
}

export function createAudioRouter(deps: AudioRouterDeps): Router {
  const router = Router();
  const { adapterRegistry, cloudAdapterRegistry } = deps;
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);

  /** A cloud audio call is only recorded once it actually produced a result. */
  const recordCloudAudio = (
    operation: 'transcribe' | 'synthesize',
    runtime: string | undefined,
    modelId: string | undefined,
    startedAt: number,
  ) => {
    recordUsage({
      modality: 'audio',
      operation,
      source: 'api',
      ...(runtime ? { runtime } : {}),
      ...(modelId ? { modelId } : {}),
      status: 'completed',
      durationMs: Date.now() - startedAt,
      units: 1,
    });
  };

  // Speech-to-text (transcription)
  router.post('/transcribe', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, audioTranscribeRequestSchema, req.body);
      if (!body) return;
      const { modelId, audioData, params } = body;
      // Validated as a provider id; the resolver narrows to the local runtimes it
      // can actually serve and returns undefined for anything else.
      const runtime = body.runtime as RuntimeType | undefined;
      const cloudStartedAt = Date.now();
      const cloudResult = await cloudTranscribe(
        cloudAdapterRegistry,
        runtime,
        modelId,
        audioData,
        params as AudioParams | undefined,
      );
      if (cloudResult) {
        recordCloudAudio('transcribe', runtime ? String(runtime) : undefined, modelId, cloudStartedAt);
        addActivity({
          type: 'runtime.audio.transcribed',
          title: 'Audio transcribed',
          message: `${runtime ?? 'cloud'} transcribed the audio.`,
          tone: 'cyan',
          status: 'success',
          durationMs: Date.now() - cloudStartedAt,
          ...defined('modelId', modelId),
          ...defined('runtime', runtime ? String(runtime) : undefined),
          entityType: 'runtime',
          entityId: String(runtime ?? 'cloud'),
        });
        return respond(res, cloudResult);
      }

      const match = await resolveSttModel(adapterRegistry, modelId, runtime);
      if (!match) {
        return fail(res, await audioModelNotFoundMessage(adapterRegistry, 'STT', modelId, runtime), 404);
      }

      if (match.model.modality !== 'audio' || match.model.type !== 'stt') {
        return fail(res, `Model ${match.model.id} does not support speech-to-text`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await measureUsage(
        {
          modality: 'audio',
          operation: 'transcribe',
          source: 'api',
          modelId: match.model.id,
          runtime: match.model.runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.audio.transcribed',
                title: failed ? 'Audio transcription failed' : 'Audio transcribed',
                message: failed
                  ? `${match.model.id} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} transcribed ${measured?.duration.toFixed(1) ?? '0.0'}s of audio.`,
                tone: failed ? 'red' : 'cyan',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        () => match.adapter.transcribe(match.model.id, audioData, params as AudioParams),
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Text-to-speech (synthesis)
  router.post('/synthesize', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, audioSynthesizeRequestSchema, req.body);
      if (!body) return;
      const { modelId, text, params } = body;
      const runtime = body.runtime as RuntimeType | undefined;
      const cloudStartedAt = Date.now();
      const cloudResult = await cloudSynthesize(
        cloudAdapterRegistry,
        runtime,
        modelId,
        text,
        params as AudioParams | undefined,
      );
      if (cloudResult) {
        recordCloudAudio('synthesize', runtime ? String(runtime) : undefined, modelId, cloudStartedAt);
        addActivity({
          type: 'runtime.audio.synthesized',
          title: 'Speech synthesized',
          message: `${runtime ?? 'cloud'} generated the audio.`,
          tone: 'cyan',
          status: 'success',
          durationMs: Date.now() - cloudStartedAt,
          ...defined('modelId', modelId),
          ...defined('runtime', runtime ? String(runtime) : undefined),
          entityType: 'runtime',
          entityId: String(runtime ?? 'cloud'),
        });
        return respond(res, { ...cloudResult, audioUrl: cloudResult.audioFile });
      }

      const match = await resolveTtsModel(adapterRegistry, modelId, runtime);
      if (!match) {
        return fail(res, await audioModelNotFoundMessage(adapterRegistry, 'TTS', modelId, runtime), 404);
      }

      if (match.model.modality !== 'audio' || match.model.type !== 'tts') {
        return fail(res, `Model ${match.model.id} does not support text-to-speech`, 400);
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await measureUsage(
        {
          modality: 'audio',
          operation: 'synthesize',
          source: 'api',
          modelId: match.model.id,
          runtime: match.model.runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.audio.synthesized',
                title: failed ? 'Speech synthesis failed' : 'Speech synthesized',
                message: failed
                  ? `${match.model.id} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} generated ${measured?.duration.toFixed(1) ?? '0.0'}s of audio.`,
                tone: failed ? 'red' : 'cyan',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        () => match.adapter.synthesize(match.model.id, text, params as AudioParams),
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}

/**
 * Legacy top-level STT/TTS endpoints. These were historically registered at the
 * root (`POST /stt`, `POST /tts`) for backward compatibility with the
 * VoiceInput/VoiceOutput components, so they CANNOT live under the `/audio`
 * sub-router. Mount the router returned here at the root prefix
 * (e.g. `router.use('/stt-tts', createAudioLegacyRouter())` — see orchestrator).
 */
export function createAudioLegacyRouter(deps: AudioRouterDeps): Router {
  const router = Router();
  const { adapterRegistry, cloudAdapterRegistry } = deps;
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);

  // Legacy STT endpoint (JSON only — accepts base64 audio data)
  router.post('/stt', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, legacySttRequestSchema, req.body);
      if (!body) return;
      const modelId = body.model || body.modelId;
      const language = body.language || 'auto';
      let audioData = body.file || body.audio || body.audioData || '';

      if (!audioData) {
        return fail(res, 'No audio data provided', 400);
      }

      // If it's raw base64 (not a data URL), wrap it
      if (!audioData.startsWith('data:')) {
        audioData = `data:audio/wav;base64,${audioData}`;
      }

      // Cloud opt-in, same as /api/audio/transcribe (see cloudTranscribe).
      const cloudStartedAt = Date.now();
      const cloudResult = await cloudTranscribe(cloudAdapterRegistry, undefined, modelId, audioData, { language });
      if (cloudResult) {
        recordUsage({
          modality: 'audio',
          operation: 'transcribe',
          source: 'api',
          ...(modelId ? { modelId } : {}),
          status: 'completed',
          durationMs: Date.now() - cloudStartedAt,
          units: 1,
        });
        return respond(res, cloudResult);
      }

      // Delegate to the same logic as /api/audio/transcribe
      const match = await resolveSttModel(adapterRegistry, modelId);
      if (!match) {
        return fail(res, await audioModelNotFoundMessage(adapterRegistry, 'STT', modelId), 404);
      }
      if (match.model.modality !== 'audio' || match.model.type !== 'stt') {
        return fail(res, `Model ${match.model.id} does not support speech-to-text`, 400);
      }
      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await measureUsage(
        {
          modality: 'audio',
          operation: 'transcribe',
          source: 'api',
          modelId: match.model.id,
          runtime: match.model.runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.audio.transcribed',
                title: failed ? 'Audio transcription failed' : 'Audio transcribed',
                message: failed
                  ? `${match.model.id} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} transcribed ${measured?.duration.toFixed(1) ?? '0.0'}s of audio.`,
                tone: failed ? 'red' : 'cyan',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        () =>
          match.adapter.transcribe(match.model.id, audioData, {
            language,
            translate: false,
          }),
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Legacy TTS endpoint
  router.post('/tts', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, legacyTtsRequestSchema, req.body);
      if (!body) return;
      const { text, model, modelId, speed } = body;

      const resolvedModelId = model || modelId;

      // Cloud opt-in, same as /api/audio/synthesize (see cloudSynthesize).
      const cloudStartedAt = Date.now();
      const cloudResult = await cloudSynthesize(cloudAdapterRegistry, undefined, resolvedModelId, text, {
        speed: speed || 1,
      });
      if (cloudResult) {
        recordUsage({
          modality: 'audio',
          operation: 'synthesize',
          source: 'api',
          ...(resolvedModelId ? { modelId: resolvedModelId } : {}),
          status: 'completed',
          durationMs: Date.now() - cloudStartedAt,
          units: 1,
        });
        return respond(res, { ...cloudResult, audioUrl: cloudResult.audioFile });
      }

      // Delegate to the same logic as /api/audio/synthesize
      const match = await resolveTtsModel(adapterRegistry, resolvedModelId);
      if (!match) {
        return fail(res, await audioModelNotFoundMessage(adapterRegistry, 'TTS', resolvedModelId), 404);
      }
      if (match.model.modality !== 'audio' || match.model.type !== 'tts') {
        return fail(res, `Model ${match.model.id} does not support text-to-speech`, 400);
      }
      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await measureUsage(
        {
          modality: 'audio',
          operation: 'synthesize',
          source: 'api',
          modelId: match.model.id,
          runtime: match.model.runtime,
          units: 1,
          onRecord: (usage, measured) => {
            const failed = usage.status === 'failed';
            addActivity(
              withUsageFields(usage, {
                type: 'runtime.audio.synthesized',
                title: failed ? 'Speech synthesis failed' : 'Speech synthesized',
                message: failed
                  ? `${match.model.id} failed: ${usage.error ?? 'unknown error'}`
                  : `${usage.runtime ?? 'local'} generated ${measured?.duration.toFixed(1) ?? '0.0'}s of audio.`,
                tone: failed ? 'red' : 'cyan',
                status: failed ? 'error' : 'success',
                entityType: 'runtime',
                entityId: usage.runtime ?? 'local',
              }),
            );
          },
        },
        () =>
          match.adapter.synthesize(match.model.id, text, {
            speed: speed || 1.0,
            pitch: 1.0,
            outputFormat: 'wav',
          }),
      );
      respond(res, { ...result, audioUrl: result.audioFile });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
