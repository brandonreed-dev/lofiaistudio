import { Router } from 'express';
import type { Request, Response } from 'express';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { AudioParams, RuntimeType } from '@lofiaistudio/shared';
import {
  audioSynthesizeRequestSchema,
  audioTranscribeRequestSchema,
  legacySttRequestSchema,
  legacyTtsRequestSchema,
} from '@lofiaistudio/shared';
import { resolveAudioModel } from './modelResolver.js';
import { createApiRouteHelpers } from './context.js';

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
  const { adapterRegistry } = deps;
  const { respond, fail, parseBody, addActivity } = createApiRouteHelpers(router);

  // Speech-to-text (transcription)
  router.post('/transcribe', async (req: Request, res: Response) => {
    try {
      const body = parseBody(res, audioTranscribeRequestSchema, req.body);
      if (!body) return;
      const { modelId, audioData, params } = body;
      // Validated as a provider id; the resolver narrows to the local runtimes it
      // can actually serve and returns undefined for anything else.
      const runtime = body.runtime as RuntimeType | undefined;
      const match = await resolveAudioModel(
        adapterRegistry,
        modelId,
        runtime,
        'stt',
      );
      if (!match) {
        return fail(
          res,
          await audioModelNotFoundMessage(adapterRegistry, 'STT', modelId, runtime),
          404,
        );
      }

      if (match.model.modality !== 'audio' || match.model.type !== 'stt') {
        return fail(
          res,
          `Model ${match.model.id} does not support speech-to-text`,
          400,
        );
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.transcribe(
        match.model.id,
        audioData,
        params as AudioParams,
      );
      addActivity({
        type: 'runtime.audio.transcribed',
        title: 'Audio transcribed',
        message: `${match.model.runtime} transcribed ${result.duration.toFixed(1)}s of audio.`,
        tone: 'cyan',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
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
      const match = await resolveAudioModel(
        adapterRegistry,
        modelId,
        runtime,
        'tts',
      );
      if (!match) {
        return fail(
          res,
          await audioModelNotFoundMessage(adapterRegistry, 'TTS', modelId, runtime),
          404,
        );
      }

      if (match.model.modality !== 'audio' || match.model.type !== 'tts') {
        return fail(
          res,
          `Model ${match.model.id} does not support text-to-speech`,
          400,
        );
      }

      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.synthesize(
        match.model.id,
        text,
        params as AudioParams,
      );
      addActivity({
        type: 'runtime.audio.synthesized',
        title: 'Speech synthesized',
        message: `${match.model.runtime} generated ${result.duration.toFixed(1)}s of audio.`,
        tone: 'cyan',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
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
  const { adapterRegistry } = deps;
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

      // Delegate to the same logic as /api/audio/transcribe
      const match = await resolveAudioModel(
        adapterRegistry,
        modelId,
        undefined,
        'stt',
      );
      if (!match) {
        return fail(
          res,
          await audioModelNotFoundMessage(adapterRegistry, 'STT', modelId),
          404,
        );
      }
      if (match.model.modality !== 'audio' || match.model.type !== 'stt') {
        return fail(
          res,
          `Model ${match.model.id} does not support speech-to-text`,
          400,
        );
      }
      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.transcribe(match.model.id, audioData, {
        language,
        translate: false,
      });
      addActivity({
        type: 'runtime.audio.transcribed',
        title: 'Audio transcribed',
        message: `${match.model.runtime} transcribed ${result.duration.toFixed(1)}s of audio.`,
        tone: 'cyan',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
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

      // Delegate to the same logic as /api/audio/synthesize
      const match = await resolveAudioModel(
        adapterRegistry,
        resolvedModelId,
        undefined,
        'tts',
      );
      if (!match) {
        return fail(
          res,
          await audioModelNotFoundMessage(adapterRegistry, 'TTS', resolvedModelId),
          404,
        );
      }
      if (match.model.modality !== 'audio' || match.model.type !== 'tts') {
        return fail(
          res,
          `Model ${match.model.id} does not support text-to-speech`,
          400,
        );
      }
      if (!match.adapter.isConnected()) {
        return fail(res, `${match.model.runtime} adapter not connected`, 503);
      }

      const result = await match.adapter.synthesize(match.model.id, text, {
        speed: speed || 1.0,
        pitch: 1.0,
        outputFormat: 'wav',
      });
      addActivity({
        type: 'runtime.audio.synthesized',
        title: 'Speech synthesized',
        message: `${match.model.runtime} generated ${result.duration.toFixed(1)}s of audio.`,
        tone: 'cyan',
        entityType: 'runtime',
        entityId: String(match.model.runtime),
      });
      respond(res, { ...result, audioUrl: result.audioFile });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
