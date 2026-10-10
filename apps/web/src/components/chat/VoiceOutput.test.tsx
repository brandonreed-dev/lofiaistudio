import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { VoiceOutput } from './VoiceOutput';
import * as audioService from '@/lib/services/audioService';
import { axeViolations, describeViolations } from '@/test/axe';

vi.mock('@/lib/services/audioService', () => ({
  synthesizeSpeech: vi.fn(async () => ({ audioFile: 'data:audio/wav;base64,AAAA' })),
}));

const synthesizeSpeech = vi.mocked(audioService.synthesizeSpeech);

const AUDIO_SRC = 'data:audio/wav;base64,AAAA';
const PLAYBACK_PARAMS = { speed: 1.0, pitch: 1.0, outputFormat: 'wav' };

/** jsdom has no media pipeline, so stand in for HTMLAudioElement. */
class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  play = vi.fn(async () => {});
  pause = vi.fn();
  constructor(public src: string) {
    created.push(this);
  }
}

const created: FakeAudio[] = [];

function button(): HTMLButtonElement {
  return screen.getByRole('button') as HTMLButtonElement;
}

describe('VoiceOutput', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    created.length = 0;
    synthesizeSpeech.mockReset();
    synthesizeSpeech.mockResolvedValue({ audioFile: AUDIO_SRC });
    vi.stubGlobal('Audio', FakeAudio);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    consoleError.mockRestore();
  });

  it('disables the button when the text is blank', () => {
    render(<VoiceOutput text="   " />);
    expect(button().disabled).toBe(true);
  });

  it('disables the button when the disabled prop is set', () => {
    render(<VoiceOutput text="hello" disabled />);
    expect(button().disabled).toBe(true);
  });

  it('enables the button when there is text to read', () => {
    render(<VoiceOutput text="hello" />);
    expect(button().disabled).toBe(false);
  });

  it('synthesises the text with the fixed playback params', async () => {
    render(<VoiceOutput text="hello" ttsModelId="tts-1" />);
    fireEvent.click(button());

    await waitFor(() => expect(synthesizeSpeech).toHaveBeenCalledTimes(1));
    expect(synthesizeSpeech).toHaveBeenCalledWith({
      modelId: 'tts-1',
      text: 'hello',
      params: PLAYBACK_PARAMS,
    });
  });

  it('omits the modelId key entirely when no model is selected', async () => {
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());

    await waitFor(() => expect(synthesizeSpeech).toHaveBeenCalledTimes(1));
    // `defined()` must drop the key rather than send `modelId: undefined`, so
    // assert on the key itself — a deep-equality check would pass either way.
    expect('modelId' in synthesizeSpeech.mock.calls[0]![0]).toBe(false);
  });

  it('passes an explicit null through, leaving the service to default it', async () => {
    render(<VoiceOutput text="hello" ttsModelId={null} />);
    fireEvent.click(button());

    await waitFor(() => expect(synthesizeSpeech).toHaveBeenCalledTimes(1));
    // `defined()` only strips `undefined` (see packages/shared/src/defined.ts);
    // `synthesizeSpeech` maps both null and absent onto its 'default' model.
    expect(synthesizeSpeech.mock.calls[0]![0].modelId).toBeNull();
  });

  it('plays the synthesised audio and flips the button to a stop control', async () => {
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.src).toBe(AUDIO_SRC);
    expect(created[0]!.play).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTitle('Stop')).toBeTruthy());
  });

  it('shows a loading state while synthesis is in flight', async () => {
    let resolve!: (value: audioService.SynthesizeResult) => void;
    synthesizeSpeech.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());

    expect(button().disabled).toBe(true);

    await act(async () => {
      resolve({ audioFile: AUDIO_SRC });
    });

    expect(button().disabled).toBe(false);
  });

  it('pauses and clears the audio when clicked while playing', async () => {
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByTitle('Stop')).toBeTruthy());

    fireEvent.click(button());

    expect(created[0]!.pause).toHaveBeenCalled();
    expect(synthesizeSpeech).toHaveBeenCalledTimes(1);
    expect(screen.getByTitle('Read aloud')).toBeTruthy();
  });

  it('returns to the idle state when playback ends', async () => {
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByTitle('Stop')).toBeTruthy());

    act(() => created[0]!.onended?.());

    expect(screen.getByTitle('Read aloud')).toBeTruthy();
  });

  it('surfaces an error when the audio element fails to play', async () => {
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());
    await waitFor(() => expect(created).toHaveLength(1));

    act(() => created[0]!.onerror?.());

    expect(screen.getByText('Failed to play audio')).toBeTruthy();
    expect(screen.getByTitle('Read aloud')).toBeTruthy();
  });

  it('shows the error message when synthesis rejects', async () => {
    synthesizeSpeech.mockRejectedValue(new Error('no tts model'));
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('no tts model')).toBeTruthy());
    expect(consoleError).toHaveBeenCalled();
  });

  it('falls back to a generic message when synthesis rejects with a non-Error', async () => {
    synthesizeSpeech.mockRejectedValue('boom');
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('Unknown error during synthesis')).toBeTruthy());
  });

  it('clears a previous error on the next attempt', async () => {
    synthesizeSpeech.mockRejectedValueOnce(new Error('first failure'));
    render(<VoiceOutput text="hello" />);
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByText('first failure')).toBeTruthy());

    fireEvent.click(button());

    await waitFor(() => expect(screen.queryByText('first failure')).toBeNull());
  });

  it('has no accessibility violations', async () => {
    render(<VoiceOutput text="hello" />);

    // `document.body` rather than the render container: the read-aloud control
    // is the only thing here, but body is the safe default and matches how the
    // portalled dialogs have to be checked (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
