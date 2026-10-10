import { Mic, MicOff, Upload } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';

/** STT audio input: file upload + microphone recording. Owns its recorder state. */
export function SttInputCard() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const { isRecording, fileInputRef, handleFileUpload, startRecording, stopRecording } = useAudioRecorder();

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
      <div className="flex flex-col gap-2.5">
        <span className="text-xs font-medium text-[var(--text-2)]">Audio Input</span>
        <div
          className={`rounded-lg border-2 border-dashed border-[var(--border-c)] px-4 py-6 text-center ${audioDataUrl ? 'bg-[var(--bg-2)]' : 'bg-transparent'}`}
        >
          {audioDataUrl ? (
            <div className="flex flex-col items-center gap-2">
              <button
                className={
                  isRecording
                    ? 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--red)] px-2.5 text-[12.5px] font-semibold text-white transition-colors'
                    : 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
                }
                onClick={isRecording ? stopRecording : startRecording}
              >
                {isRecording ? (
                  <>
                    <MicOff size={14} />
                    Stop Recording
                  </>
                ) : (
                  <>
                    <Mic size={14} />
                    Record
                  </>
                )}
              </button>
              <audio src={audioDataUrl} controls className="h-9 w-full" />
              {audioFile && <span className="text-[11px] text-[var(--text-3)]">{audioFile.name}</span>}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              {isRecording ? (
                <>
                  <div className="flex items-center gap-2 text-[var(--red)]">
                    <div className="h-2 w-2 animate-pulse rounded-full bg-[var(--red)]" />
                    <span className="text-[13px] font-semibold">Recording...</span>
                  </div>
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--red)] px-2.5 text-[12.5px] font-semibold text-white transition-colors"
                    onClick={stopRecording}
                  >
                    <MicOff size={14} />
                    Stop Recording
                  </button>
                </>
              ) : (
                <>
                  <Upload size={24} className="text-[var(--text-3)]" />
                  <span className="text-[13px] text-[var(--text-2)]">Drop an audio file here or</span>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                      <span className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors">
                        <Upload size={14} />
                        Choose File
                      </span>
                    </label>
                    <button
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                      onClick={startRecording}
                      title="Record from your microphone"
                    >
                      <Mic size={14} />
                      Click to Record
                    </button>
                  </div>
                  <span className="text-[11px] text-[var(--text-3)]">
                    Recording captures your microphone and converts the clip to WAV automatically.
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
