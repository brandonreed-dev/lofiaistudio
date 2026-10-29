/**
 * Pure WAV/audio helpers for the built-in transformers.js audio engine.
 * Kept dependency-free and side-effect-free so they are trivially testable.
 */

/** Whisper-family models need 16 kHz input. */
export const TARGET_SAMPLE_RATE = 16000;

export interface DecodedAudio {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
}

/** Decode a PCM WAV buffer (8/16/24/32-bit PCM or 32-bit float) to Float32 samples. */
export function decodeWav(buffer: Buffer): DecodedAudio {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Unsupported audio: expected a PCM WAV file (recordings and uploads are converted client-side)');
  }

  let offset = 12;
  let sampleRate = TARGET_SAMPLE_RATE;
  let channels = 1;
  let bitsPerSample = 16;
  let audioFormat = 1;
  let dataStart = -1;
  let dataLength = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (chunkId === 'fmt ') {
      audioFormat = buffer.readUInt16LE(body);
      channels = buffer.readUInt16LE(body + 2) || 1;
      sampleRate = buffer.readUInt32LE(body + 4) || TARGET_SAMPLE_RATE;
      bitsPerSample = buffer.readUInt16LE(body + 14) || 16;
    } else if (chunkId === 'data') {
      dataStart = body;
      dataLength = Math.min(chunkSize, buffer.length - body);
    }
    offset = body + chunkSize + (chunkSize % 2);
  }

  if (dataStart === -1) throw new Error('Unsupported audio: WAV data chunk not found');

  const samples = new Float32Array(Math.floor(dataLength / (bitsPerSample / 8) / channels) * channels);
  let write = 0;
  for (let i = 0; i < dataLength;) {
    for (let ch = 0; ch < channels && i < dataLength; ch += 1) {
      let value = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        value = buffer.readFloatLE(dataStart + i);
        i += 4;
      } else if (bitsPerSample === 16) {
        value = buffer.readInt16LE(dataStart + i) / 32768;
        i += 2;
      } else if (bitsPerSample === 8) {
        value = (buffer.readUInt8(dataStart + i) - 128) / 128;
        i += 1;
      } else if (bitsPerSample === 24) {
        const raw = buffer.readIntLE(dataStart + i, 3);
        value = raw / 8388608;
        i += 3;
      } else if (bitsPerSample === 32) {
        value = buffer.readInt32LE(dataStart + i) / 2147483648;
        i += 4;
      } else {
        throw new Error(`Unsupported WAV bit depth: ${bitsPerSample}`);
      }
      samples[write] = value;
      write += 1;
    }
  }

  // Average down to mono when multi-channel.
  if (channels > 1) {
    const frames = write / channels;
    const mono = new Float32Array(frames);
    for (let f = 0; f < frames; f += 1) {
      let sum = 0;
      for (let ch = 0; ch < channels; ch += 1) sum += samples[f * channels + ch] ?? 0;
      mono[f] = sum / channels;
    }
    return { samples: mono, sampleRate, channels: 1 };
  }
  return { samples, sampleRate, channels: 1 };
}

/** Naive linear-interpolation resampler — good enough for speech pipelines. */
export function resampleTo(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const src = i * ratio;
    const left = Math.floor(src);
    const right = Math.min(left + 1, samples.length - 1);
    const frac = src - left;
    out[i] = (samples[left] ?? 0) * (1 - frac) + (samples[right] ?? 0) * frac;
  }
  return out;
}

/** Encode Float32 mono samples as a 16-bit PCM WAV buffer. */
export function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * bytesPerSample);
  }
  return buffer;
}

/** Accepts a raw base64 string or a `data:audio/...;base64,...` URL. */
export function audioDataToBuffer(audioData: string): Buffer {
  const commaIndex = audioData.indexOf(',');
  const payload = audioData.startsWith('data:') && commaIndex !== -1 ? audioData.slice(commaIndex + 1) : audioData;
  return Buffer.from(payload, 'base64');
}

/** The config's `model_type` (the architecture family), when it declares one. */
export function modelTypeOf(configJson: string): string | undefined {
  try {
    const config = JSON.parse(configJson) as Record<string, unknown>;
    return typeof config.model_type === 'string' ? config.model_type : undefined;
  } catch {
    return undefined;
  }
}

/** Which pipeline a downloaded model directory serves. */
export type ModelDirKind = 'stt' | 'tts' | 'embed';

/**
 * Infer which pipeline a downloaded model directory serves.
 *
 * Families are the ones the installed transformers.js release can actually run
 * for each pipeline task: `automatic-speech-recognition` (whisper, moonshine,
 * wav2vec2, …), `text-to-speech` (vits — the MMS-TTS family, speecht5,
 * supertonic, plus Kokoro and the audio-only musicgen) and `feature-extraction`
 * (the sentence-embedding encoders: MiniLM, BGE, Nomic, E5, GTE). An unrecognised
 * directory is skipped by the adapter rather than offered as a model that cannot
 * load.
 *
 * Kokoro is matched by its *config class*, not its name: the `onnx-community`
 * repos ship a stripped config — `{"model_type": "style_text_to_speech_2"}` — and
 * transformers.js names that architecture `StyleTextToSpeech2Model`, so there is
 * no "kokoro" string anywhere in the file. Matching only the name is why a
 * correctly downloaded Kokoro model used to be invisible in the panel.
 *
 * **Order matters.** Speech families are tested first, because a Whisper encoder
 * is also a transformer encoder and its architecture string (`WhisperForConditional-
 * Generation`) would otherwise be caught by a looser embedding match. The
 * embedding arm therefore names encoder architectures explicitly (`bert`,
 * `mpnet`, `nomic`, `deberta`, `xlm-roberta`) and known embedding *repo* names
 * through `dirName`, which the caller passes because a BERT checkpoint's config
 * says nothing about whether it was trained for retrieval.
 */
export function classifyModelDir(configJson: string, dirName?: string): ModelDirKind | undefined {
  try {
    const config = JSON.parse(configJson) as Record<string, unknown>;
    const architectures = Array.isArray(config.architectures) ? (config.architectures as string[]).join(' ') : '';
    const haystack = `${architectures} ${String(config.model_type ?? '')}`.toLowerCase();
    if (haystack.includes('whisper') || haystack.includes('moonshine') || haystack.includes('wav2vec')) return 'stt';
    if (
      haystack.includes('kokoro') ||
      haystack.includes('style_text_to_speech_2') ||
      haystack.includes('vits') ||
      haystack.includes('speecht5') ||
      haystack.includes('supertonic') ||
      haystack.includes('text-to-audio') ||
      haystack.includes('musicgen')
    )
      return 'tts';

    // Sentence-embedding encoders. `nomic_bert` contains `bert`, and MPNet/DeBERTa
    // are the same shape of encoder, so one architecture check covers the families
    // transformers.js can run for `feature-extraction`.
    const embeddingArchitecture =
      haystack.includes('bert') || haystack.includes('mpnet') || haystack.includes('deberta');
    const name = dirName?.toLowerCase() ?? '';
    const embeddingName = ['minilm', 'bge-', 'bge_', 'nomic-embed', 'e5-', 'e5_', 'gte-', 'mpnet', 'embed'].some(
      (hint) => name.includes(hint),
    );

    return embeddingArchitecture || embeddingName ? 'embed' : undefined;
  } catch {
    return undefined;
  }
}
