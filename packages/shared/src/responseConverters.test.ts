import { describe, expect, it } from 'vitest';
import type { StudioResponse } from './types/index.js';
import {
  audioSpeechToRequest,
  audioTranscriptionToRequest,
  chatToResponseRequest,
  completionToResponseRequest,
  imageToResponseRequest,
  model3DToResponseRequest,
  responseImages,
  responseModel3D,
  responseOutputText,
  responseSpeech,
  responseTranscription,
  responseVideo,
  videoToResponseRequest,
} from './responseConverters.js';

/**
 * The one place a panel-side request becomes the OpenAI-shaped payload the server (and, through
 * it, a cloud provider) understands.
 *
 * These converters are the contract between the Studio's own parameters and a wire format it
 * does not own, so the tests pin two things: the operation each mode names, and the rule that an
 * unset parameter is **absent** rather than `undefined` — `JSON.stringify` drops it either way,
 * but a provider validates the key's presence, not just its value.
 */

const response = (output: StudioResponse['output'], extra: Partial<StudioResponse> = {}): StudioResponse => ({
  id: 'r',
  object: 'response',
  createdAt: new Date(0).toISOString(),
  model: 'm',
  status: 'completed',
  provider: 'local',
  output,
  ...extra,
});

describe('text converters', () => {
  it('prepends a system prompt and maps the sampling parameters', () => {
    const chat = chatToResponseRequest({
      modelId: 'llama3',
      systemPrompt: 'Be direct.',
      messages: [{ role: 'user', content: 'Hello' }],
      params: { temperature: 0.2, topP: 0.9, maxTokens: 64, seed: 7 },
      runtime: 'llama-cpp',
      stream: true,
      tools: [{ type: 'function', function: { name: 'ping', parameters: {} } }],
    });

    expect(chat.modality).toBe('text');
    expect(chat.provider).toBe('local');
    expect(chat.providerOptions.localai).toMatchObject({ operation: 'chat', runtime: 'llama-cpp' });
    expect(chat.input).toEqual([
      { type: 'message', role: 'system', content: 'Be direct.' },
      { type: 'message', role: 'user', content: 'Hello' },
    ]);
    expect(chat).toMatchObject({ temperature: 0.2, topP: 0.9, maxOutputTokens: 64, seed: 7, stream: true });
    expect(chat.tools?.[0]?.function.name).toBe('ping');
  });

  it('leaves an unset parameter out entirely', () => {
    const chat = chatToResponseRequest({ modelId: 'llama3', messages: [{ role: 'user', content: 'Hi' }] });

    // No system prompt, no runtime, no stream, no tools — and no `undefined` keys.
    expect(chat.input).toEqual([{ type: 'message', role: 'user', content: 'Hi' }]);
    expect(chat).not.toHaveProperty('stream');
    expect(chat).not.toHaveProperty('runtime');
    expect(chat).not.toHaveProperty('tools');
    expect(chat).not.toHaveProperty('temperature');
    expect(chat.providerOptions.localai).not.toHaveProperty('runtime');
  });

  it('names a completion as a completion, with the prompt as its input', () => {
    const completion = completionToResponseRequest({
      modelId: 'llama3',
      prompt: 'Once upon',
      params: { maxTokens: 8 },
    });

    expect(completion.input).toBe('Once upon');
    expect(completion.providerOptions.localai.operation).toBe('completion');
    expect(completion.maxOutputTokens).toBe(8);
  });
});

describe('response extractors', () => {
  it('reads text from the shortcut or from the message parts', () => {
    expect(responseOutputText(response([], { outputText: 'shortcut' }))).toBe('shortcut');
    expect(
      responseOutputText(
        response([
          { type: 'message', id: 'o', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] },
          { type: 'message', id: 'p', role: 'assistant', content: [{ type: 'output_text', text: ' go' }] },
        ]),
      ),
    ).toBe('ok go');
    // A message with no content contributes nothing rather than `undefined`.
    expect(responseOutputText(response([{ type: 'message', id: 'o', role: 'assistant' }]))).toBe('');
    expect(responseOutputText(response([]))).toBe('');
  });

  it('keeps only the seeds a runtime actually reported', () => {
    expect(
      responseImages(
        response([
          { type: 'image_generation_call', id: 'i', result: 'a.png', seed: 7 },
          { type: 'image_generation_call', id: 'j', result: 'b.png' },
          { type: 'message', id: 'm', role: 'assistant', content: [] },
        ]),
      ),
    ).toEqual({ images: ['a.png', 'b.png'], seeds: [7] });
  });

  it('reports a video only when one was produced, with zeroed defaults', () => {
    expect(responseVideo(response([]))).toBeUndefined();
    expect(responseVideo(response([{ type: 'output_video', id: 'v', videoFile: 'out.mp4' }]))).toEqual({
      videoFile: 'out.mp4',
      duration: 0,
      frames: 0,
    });
  });

  it('reads a transcription and a speech result, including the base64 shape', () => {
    expect(responseTranscription(response([]))).toEqual({ text: '', duration: 0 });
    expect(
      responseTranscription(response([{ type: 'audio_transcription', id: 't', text: 'hi', duration: 1.5 }])),
    ).toEqual({ text: 'hi', duration: 1.5 });

    expect(responseSpeech(response([]))).toBeUndefined();
    // A local engine writes a file; a cloud provider returns base64 in `data`.
    expect(responseSpeech(response([{ type: 'audio_speech', id: 's', audioFile: 'a.wav' }]))).toEqual({
      audioFile: 'a.wav',
      duration: 0,
    });
    expect(responseSpeech(response([{ type: 'audio_speech', id: 's', data: 'base64' }]))).toEqual({
      audioFile: 'base64',
      duration: 0,
    });
  });

  it('reads 3D files and their reported seeds', () => {
    expect(
      responseModel3D(
        response([
          { type: '3d_generation_call', id: 'a', result: 'mug.glb', seed: 3 },
          { type: '3d_generation_call', id: 'b', result: 'cup.glb' },
        ]),
      ),
    ).toEqual({ modelFiles: ['mug.glb', 'cup.glb'], seeds: [3] });
    expect(responseModel3D(response([]))).toEqual({ modelFiles: [], seeds: [] });
  });
});

describe('media converters', () => {
  it('names the image and video operations', () => {
    expect(imageToResponseRequest({ modelId: 'sdxl', prompt: 'desk' }).providerOptions.localai.operation).toBe(
      'text-to-image',
    );

    const withReference = imageToResponseRequest({
      modelId: 'sdxl',
      prompt: 'desk',
      negativePrompt: 'blurry',
      referenceImage: 'data:image/png;base64,abc',
      params: { width: 768, height: 432, steps: 20 },
      runtime: 'comfyui',
    });
    expect(withReference.providerOptions.localai).toMatchObject({
      operation: 'image-to-image',
      negativePrompt: 'blurry',
      referenceImage: 'data:image/png;base64,abc',
      image: { width: 768, height: 432, steps: 20 },
    });
    expect(withReference.input).toEqual([
      {
        type: 'message',
        role: 'user',
        content: [
          { type: 'input_text', text: 'desk' },
          { type: 'input_image', imageUrl: 'data:image/png;base64,abc' },
        ],
      },
    ]);

    expect(videoToResponseRequest({ modelId: 'wan', prompt: 'pan' }).providerOptions.localai.operation).toBe(
      'text-to-video',
    );
    expect(
      videoToResponseRequest({ modelId: 'wan', prompt: 'pan', referenceImage: 'data:image/png;base64,abc' })
        .providerOptions.localai.operation,
    ).toBe('image-to-video');
  });

  it('maps audio parameters, with JSON fixed for a transcription', () => {
    const transcription = audioTranscriptionToRequest({
      modelId: 'whisper',
      audioData: 'data:audio/wav;base64,abc',
      params: { language: 'en', translate: true },
      runtime: 'transformers',
    });
    expect(transcription).toMatchObject({
      model: 'whisper',
      file: 'data:audio/wav;base64,abc',
      language: 'en',
      translate: true,
      responseFormat: 'json',
      runtime: 'transformers',
    });

    const speech = audioSpeechToRequest({
      modelId: 'kokoro',
      text: 'Hello there',
      params: { speed: 1.1, pitch: 2, outputFormat: 'wav' },
    });
    expect(speech).toMatchObject({
      model: 'kokoro',
      input: 'Hello there',
      speed: 1.1,
      pitch: 2,
      responseFormat: 'wav',
    });
    expect(speech).not.toHaveProperty('runtime');
  });

  it('names the 3D operations and declares the tool', () => {
    const text = model3DToResponseRequest({ modelId: 'hunyuan', prompt: 'a mug' });
    expect(text.providerOptions.localai.operation).toBe('text-to-3d');
    expect(text.tools).toEqual([{ type: '3d_generation' }]);
    expect(text.input).toBe('a mug');

    const image = model3DToResponseRequest({
      modelId: 'hunyuan',
      prompt: 'a mug',
      referenceImage: 'data:image/png;base64,abc',
      params: { octreeResolution: 256 },
    });
    expect(image.providerOptions.localai).toMatchObject({
      operation: 'image-to-3d',
      referenceImage: 'data:image/png;base64,abc',
      model3d: { octreeResolution: 256 },
    });
  });
});
