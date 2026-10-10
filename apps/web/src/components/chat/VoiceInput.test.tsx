import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VoiceInput } from './VoiceInput';
import { axeViolations, describeViolations } from '@/test/axe';
import * as audioService from '@/lib/services/audioService';
import * as audioEncoding from '../panels/audio/audioEncoding';

vi.mock('@/lib/services/audioService', () => ({
  transcribeAudio: vi.fn(async () => ({ text: 'hello there' })),
}));
vi.mock('../panels/audio/audioEncoding', () => ({
  convertBlobToWav: vi.fn(async () => new File(['wav'], 'audio.wav', { type: 'audio/wav' })),
}));

const transcribeAudio = vi.mocked(audioService.transcribeAudio);
const convertBlobToWav = vi.mocked(audioEncoding.convertBlobToWav);

/** The recording pipeline jsdom does not implement. */
const instances: MockMediaRecorder[] = [];

class MockMediaRecorder {
  static isTypeSupported = vi.fn(() => true);
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  stream: { getTracks: () => { stop: () => void }[] };
  start = vi.fn(() => {
    this.state = 'recording';
  });
  stop = vi.fn(() => {
    this.state = 'inactive';
    this.onstop?.();
  });
  constructor(stream: { getTracks: () => { stop: () => void }[] }, options: { mimeType: string }) {
    this.stream = stream;
    this.mimeType = options.mimeType;
    instances.push(this);
  }
}

function recorder(): MockMediaRecorder {
  const instance = instances[0];
  if (!instance) throw new Error('No MediaRecorder was constructed');
  return instance;
}

function button(): HTMLButtonElement {
  return screen.getByRole('button') as HTMLButtonElement;
}

describe('VoiceInput', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let trackStop: ReturnType<typeof vi.fn>;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    instances.length = 0;
    trackStop = vi.fn();
    getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] }));
    MockMediaRecorder.isTypeSupported.mockReturnValue(true);

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
      writable: true,
    });
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);

    transcribeAudio.mockReset();
    transcribeAudio.mockResolvedValue({ text: 'hello there' });
    convertBlobToWav.mockReset();
    convertBlobToWav.mockResolvedValue(new File(['wav'], 'audio.wav', { type: 'audio/wav' }));
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it('starts idle with a start-recording control', () => {
    render(<VoiceInput onTranscription={() => {}} />);

    expect(button().disabled).toBe(false);
    expect(screen.getByTitle('Start voice input')).toBeTruthy();
  });

  it('is disabled when the parent says so', () => {
    render(<VoiceInput onTranscription={() => {}} disabled />);

    expect(button().disabled).toBe(true);
  });

  it('asks for the microphone and records as webm when supported', async () => {
    render(<VoiceInput onTranscription={() => {}} />);

    fireEvent.click(button());

    await waitFor(() => expect(instances).toHaveLength(1));
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(recorder().mimeType).toBe('audio/webm');
    expect(recorder().start).toHaveBeenCalled();
    expect(screen.getByTitle('Stop recording')).toBeTruthy();
  });

  it('falls back to mp4 when webm is unsupported', async () => {
    MockMediaRecorder.isTypeSupported.mockReturnValue(false);
    render(<VoiceInput onTranscription={() => {}} />);

    fireEvent.click(button());

    await waitFor(() => expect(instances).toHaveLength(1));
    expect(recorder().mimeType).toBe('audio/mp4');
  });

  it('stops instead of starting when already recording', async () => {
    render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    fireEvent.click(button());

    expect(recorder().stop).toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('transcribes the recording and hands the text up', async () => {
    const onTranscription = vi.fn();
    render(<VoiceInput onTranscription={onTranscription} sttModelId="whisper" />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    fireEvent.click(button());

    await waitFor(() => expect(onTranscription).toHaveBeenCalledWith('hello there'));
    expect(convertBlobToWav).toHaveBeenCalledTimes(1);
    expect(transcribeAudio).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'whisper',
        audioDataUrl: expect.stringContaining('data:'),
        params: { language: 'auto', translate: false },
      }),
    );
    expect(trackStop).toHaveBeenCalled();
  });

  it('omits the modelId key when no STT model is selected', async () => {
    render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    fireEvent.click(button());

    await waitFor(() => expect(transcribeAudio).toHaveBeenCalledTimes(1));
    // `defined()` drops the key rather than sending `modelId: undefined`.
    expect('modelId' in transcribeAudio.mock.calls[0]![0]).toBe(false);
  });

  it('ignores empty audio chunks', async () => {
    render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    recorder().ondataavailable?.({ data: new Blob([]) });
    recorder().ondataavailable?.({ data: new Blob(['chunk']) });
    fireEvent.click(button());

    await waitFor(() => expect(convertBlobToWav).toHaveBeenCalledTimes(1));
    const blob = convertBlobToWav.mock.calls[0]![0];
    expect(await blob.text()).toBe('chunk');
  });

  it('surfaces a transcription failure', async () => {
    transcribeAudio.mockRejectedValue(new Error('asr offline'));
    render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('asr offline')).toBeTruthy());
    expect(consoleError).toHaveBeenCalled();
  });

  it('surfaces a non-Error transcription failure generically', async () => {
    transcribeAudio.mockRejectedValue('boom');
    render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('Unknown error during transcription')).toBeTruthy());
  });

  it('surfaces a microphone error', async () => {
    getUserMedia.mockRejectedValue(new Error('NotAllowedError'));
    render(<VoiceInput onTranscription={() => {}} />);

    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('NotAllowedError')).toBeTruthy());
  });

  it('falls back to a generic message for a non-Error microphone failure', async () => {
    getUserMedia.mockRejectedValue('nope');
    render(<VoiceInput onTranscription={() => {}} />);

    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('Microphone access denied')).toBeTruthy());
  });

  it('releases the microphone when unmounted mid-recording', async () => {
    const { unmount } = render(<VoiceInput onTranscription={() => {}} />);
    fireEvent.click(button());
    await waitFor(() => expect(instances).toHaveLength(1));

    unmount();

    expect(trackStop).toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    render(<VoiceInput onTranscription={() => {}} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
