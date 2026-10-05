import { Mic, MicOff, Upload } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';

/** STT audio input: file upload + microphone recording. Owns its recorder state. */
export function SttInputCard() {
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioDataUrl = useAudioStore((s) => s.audioDataUrl);
  const { isRecording, fileInputRef, handleFileUpload, startRecording, stopRecording } = useAudioRecorder();

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Audio Input</span>
        <div style={{
          border: '2px dashed var(--border-c)', borderRadius: 8,
          padding: '24px 16px', textAlign: 'center',
          background: audioDataUrl ? 'var(--bg-2)' : 'transparent',
        }}>
          {audioDataUrl ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <button
                className={`orch-btn sm ${isRecording ? '' : 'ghost'}`}
                onClick={isRecording ? stopRecording : startRecording}
                style={isRecording ? { background: 'var(--red)', color: '#fff' } : undefined}
              >
                {isRecording ? <><MicOff size={14} />Stop Recording</> : <><Mic size={14} />Record</>}
              </button>
              <audio src={audioDataUrl} controls style={{ width: '100%', height: 36 }} />
              {audioFile && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{audioFile.name}</span>}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              {isRecording ? (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--red)' }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--red)', animation: 'pulse 1s infinite' }} />
                    <span style={{ fontSize: 13, fontWeight: 600 }}>Recording...</span>
                  </div>
                  <button className="orch-btn sm" onClick={stopRecording} style={{ background: 'var(--red)', color: '#fff' }}>
                    <MicOff size={14} />Stop Recording
                  </button>
                </>
              ) : (
                <>
                  <Upload size={24} style={{ color: 'var(--text-3)' }} />
                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>Drop an audio file here or</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <label style={{ cursor: 'pointer' }}>
                      <input ref={fileInputRef} type="file" accept="audio/*" style={{ display: 'none' }} onChange={handleFileUpload} />
                      <span className="orch-btn sm"><Upload size={14} />Choose File</span>
                    </label>
                    <button className="orch-btn sm ghost" onClick={startRecording} title="Record from your microphone">
                      <Mic size={14} />Click to Record
                    </button>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Recording captures your microphone and converts the clip to WAV automatically.</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
