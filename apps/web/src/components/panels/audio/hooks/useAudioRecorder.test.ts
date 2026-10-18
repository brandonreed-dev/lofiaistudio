import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useAudioStore } from '@/stores/audioStore';
import { levelFromWaveform, useAudioRecorder } from './useAudioRecorder';

installMemoryStorage();

// The WAV conversion opens an AudioContext, which jsdom does not have. The
// recorder's own behaviour is what is under test, so the conversion is stubbed.
vi.mock('../audioEncoding', () => ({
  convertBlobToWav: vi.fn(async () => new File(['wav'], 'recording.wav', { type: 'audio/wav' })),
}));

/** Minimal MediaRecorder stand-in: the hook only starts, stops and listens. */
class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(readonly stream: unknown) {
    FakeMediaRecorder.instances.push(this);
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['chunk'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

const stoppedTracks: { stop: ReturnType<typeof vi.fn> }[] = [];

function stubMicrophone(denied = false) {
  const track = { stop: vi.fn() };
  stoppedTracks.push(track);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: denied
        ? vi.fn(() => Promise.reject(new Error('denied')))
        : vi.fn(async () => ({ getTracks: () => [track] })),
    },
  });
  return track;
}

beforeEach(() => {
  FakeMediaRecorder.instances = [];
  stoppedTracks.length = 0;
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  stubMicrophone();
  useAudioStore.setState({ audioFile: null, audioDataUrl: null, errorMessage: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('levelFromWaveform', () => {
  it('reads silence as zero and clamps a hot signal to one', () => {
    expect(levelFromWaveform(new Uint8Array([]))).toBe(0);
    expect(levelFromWaveform(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(levelFromWaveform(new Uint8Array([0, 255]))).toBe(1);
  });

  it('reports a level between zero and one for a quiet signal', () => {
    const level = levelFromWaveform(new Uint8Array([138, 118, 128, 128]));
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(1);
  });
});

describe('useAudioRecorder', () => {
  it('loads a chosen file as the STT input', async () => {
    const { result } = renderHook(() => useAudioRecorder());

    await act(async () => {
      result.current.loadFile(new File(['abc'], 'clip.wav', { type: 'audio/wav' }));
    });

    await waitFor(() => expect(useAudioStore.getState().audioDataUrl).toContain('data:'));
    expect(useAudioStore.getState().audioFile?.name).toBe('clip.wav');
  });

  it('reports a denied microphone instead of failing silently', async () => {
    stubMicrophone(true);
    const { result } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });

    expect(result.current.isRecording).toBe(false);
    expect(useAudioStore.getState().errorMessage).toBe('Microphone access denied');
  });

  it('times a recording while it runs', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(result.current.elapsedSeconds).toBeGreaterThan(0);
  });

  it('hands the converted clip to the store when recording stops', async () => {
    const { result } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.isRecording).toBe(true);

    await act(async () => {
      result.current.stopRecording();
    });

    expect(result.current.isRecording).toBe(false);
    await waitFor(() => expect(useAudioStore.getState().audioFile?.name).toBe('recording.wav'));
    expect(useAudioStore.getState().audioDataUrl).toContain('data:');
  });

  it('releases the microphone when the card unmounts', async () => {
    const track = stubMicrophone();
    const { result, unmount } = renderHook(() => useAudioRecorder());

    await act(async () => {
      await result.current.startRecording();
    });

    unmount();

    expect(track.stop).toHaveBeenCalled();
  });
});
