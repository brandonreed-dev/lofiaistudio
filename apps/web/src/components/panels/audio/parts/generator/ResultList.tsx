import { Mic, Volume2, Trash2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import type { AudioResult } from '@/stores/audioStore';
import { PlayButton } from '../shared/PlayButton';
import { StarButton } from '../shared/StarButton';
import { CopyButton } from '../shared/CopyButton';

/** Current-session results gallery (grid). Reads everything from the store. */
export function ResultList() {
  const mode = useAudioStore((s) => s.mode);
  const transcriptions = useAudioStore((s) => s.transcriptions);
  const syntheses = useAudioStore((s) => s.syntheses);
  const clearTranscriptions = useAudioStore((s) => s.clearTranscriptions);
  const clearSyntheses = useAudioStore((s) => s.clearSyntheses);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);

  const results: AudioResult[] = mode === 'stt'
    ? transcriptions.map((data) => ({ type: 'transcription', data }))
    : syntheses.map((data) => ({ type: 'synthesis', data }));
  const count = results.length;

  return (
    <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">{mode === 'stt' ? <Mic size={14} /> : <Volume2 size={14} />}{mode === 'stt' ? 'Transcriptions' : 'Generated Audio'}</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{count} result{count !== 1 ? 's' : ''}</span>
          <button className="orch-btn xs ghost" onClick={mode === 'stt' ? clearTranscriptions : clearSyntheses} style={{ color: 'var(--red)' }}><Trash2 size={12} />Clear</button>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {count === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
            {mode === 'stt' ? <Mic size={40} style={{ opacity: 0.3, marginBottom: 12 }} /> : <Volume2 size={40} style={{ opacity: 0.3, marginBottom: 12 }} />}
            <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
              {mode === 'stt' ? 'No transcriptions yet' : 'No audio generated yet'}
            </p>
            <p style={{ fontSize: 13 }}>
              {mode === 'stt' ? 'Upload or record audio and click Transcribe' : 'Enter text and click Synthesize Speech'}
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
            {results.map((result) => (
              <div
                key={result.data.id}
                className="orch-row"
                style={{ cursor: 'pointer', flexDirection: 'column', alignItems: 'stretch', padding: 12, borderRadius: 8, border: '1px solid var(--border-c)' }}
                onClick={() => setSelectedResult(result)}
              >
                <p style={{ fontSize: 13, lineHeight: 1.4, marginBottom: 8, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{result.data.text}</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-2)' }}>
                  <span>{result.data.duration.toFixed(1)}s</span>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
                    {result.type === 'synthesis' && (
                      <PlayButton audioUrl={result.data.audioUrl} id={result.data.id} />
                    )}
                    <StarButton id={result.data.id} />
                    <CopyButton text={result.data.text} id={result.data.id} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
