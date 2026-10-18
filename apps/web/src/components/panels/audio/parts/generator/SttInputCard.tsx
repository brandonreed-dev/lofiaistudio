import { useEffect, useState, type DragEvent } from 'react';
import { FileAudio, Mic, Square, Upload, X } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';
import { useAudioWaveform } from '../../hooks/useAudioWaveform';
import { formatAudioDuration } from '../../audioHelpers';
import { AudioWaveform } from '../shared/AudioWaveform';

/** Live meter window, matching the recorder's rolling buffer. */
const METER_BARS = 64;

const GHOST =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors';

/**
 * STT audio input: record from the microphone, or drop / choose a file.
 *
 * Three states, matching the redesign — idle (the drop zone), recording (stop
 * button, wall-clock timer, live meter) and ready (the clip's name, duration,
 * waveform and a remove button). The recorder hook owns the capture; this card
 * owns only the drag-over highlight and the duration probe.
 */
export function SttInputCard() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const setAudioFile = useAudioStore((s) => s.setAudioFile);
  const setAudioDataUrl = useAudioStore((s) => s.setAudioDataUrl);
  const {
    isRecording,
    elapsedSeconds,
    levels,
    fileInputRef,
    loadFile,
    handleFileUpload,
    startRecording,
    stopRecording,
  } = useAudioRecorder();
  const peaks = useAudioWaveform(audioDataUrl);
  const [dragging, setDragging] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);

  // The clip's own duration, read from its metadata. Stays `null` until the
  // browser reports it (and in jsdom), in which case the row shows the name
  // alone rather than a made-up length.
  useEffect(() => {
    if (!audioDataUrl) {
      setDuration(null);
      return;
    }
    const probe = new Audio();
    probe.preload = 'metadata';
    const onLoaded = () => setDuration(Number.isFinite(probe.duration) ? probe.duration : null);
    probe.addEventListener('loadedmetadata', onLoaded);
    probe.src = audioDataUrl;
    return () => {
      probe.removeEventListener('loadedmetadata', onLoaded);
      probe.src = '';
    };
  }, [audioDataUrl]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const remove = () => {
    setAudioFile(null);
    setAudioDataUrl(null);
  };

  // A fixed-width window that fills from the left, so the bars do not stretch
  // while a recording starts.
  const meter = [...new Array<number>(Math.max(0, METER_BARS - levels.length)).fill(0), ...levels];

  return (
    <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors">
      {isRecording ? (
        <div className="flex flex-col items-center gap-2 py-2.5 text-center">
          <button
            type="button"
            aria-label="Stop recording"
            onClick={stopRecording}
            className="mb-3 grid h-[68px] w-[68px] cursor-pointer place-items-center rounded-full border-0 bg-[var(--red)] text-white shadow-[0_0_0_8px_rgba(229,72,77,0.2)]"
          >
            <Square size={22} fill="currentColor" />
          </button>
          <div className="text-[22px] font-bold tabular-nums text-[var(--text-0)]">
            {formatAudioDuration(elapsedSeconds)}
          </div>
          <AudioWaveform peaks={meter} className="w-full" />
          <p className="mt-1.5 text-xs text-[var(--text-2)]">
            Recording… click stop when done. Saved as WAV automatically.
          </p>
        </div>
      ) : audioDataUrl ? (
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--bg-3)] text-[var(--text-1)]">
            <FileAudio size={16} />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-semibold text-[var(--text-0)]">
              {audioFile?.name ?? 'recording.wav'}
            </div>
            <div className="text-xs text-[var(--text-2)]">
              {duration === null ? 'audio clip' : `${formatAudioDuration(duration)} · audio clip`}
            </div>
          </div>
          <AudioWaveform peaks={peaks} className="min-w-0 flex-1" />
          <button
            type="button"
            aria-label="Remove the audio"
            title="Remove the audio"
            onClick={remove}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center gap-2 rounded-[14px] border-2 border-dashed px-4 py-6 text-center transition-colors ${
            dragging ? 'border-[var(--accent)] bg-[var(--accent)]/12' : 'border-[var(--border-c)]'
          }`}
        >
          <button
            type="button"
            aria-label="Record from your microphone"
            title="Record"
            onClick={() => void startRecording()}
            className="mb-1 grid h-[68px] w-[68px] cursor-pointer place-items-center rounded-full border-0 bg-[var(--accent)] text-white shadow-[0_0_0_8px_rgba(109,74,255,0.15)]"
          >
            <Mic size={24} />
          </button>
          <p className="text-[13.5px] text-[var(--text-1)]">
            <span className="font-semibold text-[var(--text-0)]">Click to record</span> or drop an audio file here
          </p>
          <div className="mt-1">
            <label className={GHOST}>
              <Upload size={14} />
              Choose file
              <input ref={fileInputRef} type="file" accept="audio/*" className="hidden" onChange={handleFileUpload} />
            </label>
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-3)]">
            WAV, MP3, M4A, OGG · recordings are converted to WAV automatically
          </p>
        </div>
      )}
    </div>
  );
}
