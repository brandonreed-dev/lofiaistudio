import { describe, it, expect } from 'vitest';
import { TARGET_SAMPLE_RATE, audioDataToBuffer, classifyModelDir, decodeWav, encodeWav, resampleTo } from './wav.js';

describe('WAV encode/decode round-trip', () => {
  it('round-trips 16-bit mono samples', () => {
    const original = new Float32Array([0, 0.25, -0.5, 0.99, -0.99]);
    const wav = encodeWav(original, 16000);
    const decoded = decodeWav(wav);
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.channels).toBe(1);
    expect(decoded.samples.length).toBe(original.length);
    for (let i = 0; i < original.length; i += 1) {
      // 16-bit quantization tolerance.
      expect(Math.abs(decoded.samples[i] - original[i])).toBeLessThan(0.001);
    }
  });

  it('rejects non-WAV buffers with a helpful message', () => {
    const notWav = Buffer.alloc(64, 0);
    expect(() => decodeWav(notWav)).toThrow(/expected a PCM WAV/);
    expect(() => decodeWav(Buffer.from('hello world this is not audio at all!!'))).toThrow(/PCM WAV/);
  });

  it('decodes 16-bit stereo by averaging to mono', () => {
    // Hand-build a stereo WAV: left=+0.5, right=-0.5 → mono 0.
    const data = Buffer.alloc(4);
    data.writeInt16LE(16384, 0);
    data.writeInt16LE(-16384, 2);
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + 4, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(2, 22); // stereo
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(16000 * 4, 28);
    header.writeUInt16LE(4, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(4, 40);
    const decoded = decodeWav(Buffer.concat([header, data]));
    expect(decoded.channels).toBe(1);
    expect(decoded.samples.length).toBe(1);
    expect(Math.abs(decoded.samples[0])).toBeLessThan(0.0001);
  });
});

describe('resampleTo', () => {
  it('returns the same array when rates match', () => {
    const samples = new Float32Array([1, 2, 3]);
    expect(resampleTo(samples, 16000, 16000)).toBe(samples);
  });

  it('upsamples 8 kHz → 16 kHz to the expected length', () => {
    const oneSecond = new Float32Array(8000).fill(0.5);
    const out = resampleTo(oneSecond, 8000, TARGET_SAMPLE_RATE);
    expect(out.length).toBe(16000);
    expect(out[100]).toBeCloseTo(0.5, 5);
  });

  it('downsamples 48 kHz → 16 kHz to the expected length', () => {
    const oneSecond = new Float32Array(48000).fill(0.25);
    const out = resampleTo(oneSecond, 48000, TARGET_SAMPLE_RATE);
    expect(out.length).toBe(16000);
    expect(out[500]).toBeCloseTo(0.25, 5);
  });

  it('handles empty input', () => {
    expect(resampleTo(new Float32Array(0), 8000, 16000).length).toBe(0);
  });
});

describe('audioDataToBuffer', () => {
  it('decodes a data URL', () => {
    const buffer = Buffer.from('wav-bytes');
    const url = `data:audio/wav;base64,${buffer.toString('base64')}`;
    expect(audioDataToBuffer(url).equals(buffer)).toBe(true);
  });

  it('decodes a bare base64 payload', () => {
    const buffer = Buffer.from('plain');
    expect(audioDataToBuffer(buffer.toString('base64')).equals(buffer)).toBe(true);
  });
});

describe('classifyModelDir', () => {
  it('classifies Whisper configs as stt', () => {
    const config = JSON.stringify({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'] });
    expect(classifyModelDir(config)).toBe('stt');
  });

  it('classifies Kokoro configs as tts', () => {
    const config = JSON.stringify({ model_type: 'kokoro', architectures: ['KokoroForConditionalGeneration'] });
    expect(classifyModelDir(config)).toBe('tts');
  });

  it('classifies the config a real Kokoro download ships', () => {
    // onnx-community/Kokoro-82M-v1.0-ONNX has no `architectures` and no "kokoro"
    // anywhere: transformers.js names the architecture after its config class
    // (`StyleTextToSpeech2Model`), which is the only signal in the file.
    expect(classifyModelDir(JSON.stringify({ model_type: 'style_text_to_speech_2' }))).toBe('tts');
  });

  it('classifies the text-to-speech families the built-in engine can run', () => {
    // MMS-TTS repos (e.g. Xenova/mms-tts-eng) declare `vits`; Supertonic repos
    // ship `voices/*.bin` speaker packs alongside their ONNX weights.
    expect(classifyModelDir(JSON.stringify({ model_type: 'vits' }))).toBe('tts');
    expect(classifyModelDir(JSON.stringify({ model_type: 'speecht5' }))).toBe('tts');
    expect(classifyModelDir(JSON.stringify({ model_type: 'supertonic' }))).toBe('tts');
  });

  it('classifies sentence-embedding encoders as embed', () => {
    // The three families transformers.js can run for `feature-extraction`, as their
    // configs actually read: a BERT checkpoint, an MPNet one, and Nomic's own arch.
    expect(classifyModelDir(JSON.stringify({ architectures: ['BertModel'], model_type: 'bert' }))).toBe('embed');
    expect(classifyModelDir(JSON.stringify({ architectures: ['MPNetModel'], model_type: 'mpnet' }))).toBe('embed');
    expect(classifyModelDir(JSON.stringify({ architectures: ['NomicBertModel'], model_type: 'nomic_bert' }))).toBe(
      'embed',
    );
  });

  it('uses the repo name for an encoder whose config alone says nothing', () => {
    // A `model_type: 'new'` checkpoint (Jina/GTE) is not identifiable from its config,
    // which is why the caller passes the directory it was found in.
    const config = JSON.stringify({ architectures: ['NewModel'], model_type: 'new' });
    expect(classifyModelDir(config)).toBeUndefined();
    expect(classifyModelDir(config, 'Xenova/bge-small-en-v1.5')).toBe('embed');
    expect(classifyModelDir(config, 'all-MiniLM-L6-v2')).toBe('embed');
  });

  it('keeps a speech family out of the embedding arm even when the name looks like one', () => {
    // Order is the contract: Whisper's encoder is a transformer encoder, and a repo can
    // be named anything. Whoever downloads speech into `models/embeddings` must not get
    // a "text" model that answers with audio weights.
    expect(
      classifyModelDir(
        JSON.stringify({ architectures: ['WhisperForConditionalGeneration'], model_type: 'whisper' }),
        'Xenova/bge-whisper-mix',
      ),
    ).toBe('stt');
  });

  it('returns undefined for unknown or invalid configs', () => {
    expect(classifyModelDir(JSON.stringify({ model_type: 'llama' }))).toBeUndefined();
    expect(classifyModelDir('not json at all')).toBeUndefined();
  });
});
