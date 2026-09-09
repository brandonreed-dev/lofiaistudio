import { X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioModelLists } from '../../hooks/useAudioModels';

interface ParamsPanelProps {
  onClose: () => void;
}

/** Mode-specific model + parameter controls. Params state lives in the store. */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const mode = useAudioStore((s) => s.mode);
  const params = useAudioStore((s) => s.params);
  const setParams = useAudioStore((s) => s.setParams);
  const { sttModels, ttsModels, } = useAudioModelLists();
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const setSelectedSttModel = useAudioStore((s) => s.setSelectedSttModel);
  const setSelectedTtsModel = useAudioStore((s) => s.setSelectedTtsModel);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {mode === 'stt' ? (
          <Field label="STT Model">
            <select
              className="orch-select"
              value={selectedSttModel || ''}
              onChange={(e) => setSelectedSttModel(e.target.value || null)}
              disabled={sttModels.length === 0}
            >
              {sttModels.length === 0
                ? <option value="">No STT models available</option>
                : sttModels.map((model) => (
                  <option key={`${model.runtime}:${model.id}`} value={model.id}>{model.name} ({model.runtime})</option>
                ))}
            </select>
          </Field>
        ) : (
          <Field label="TTS Model">
            <select
              className="orch-select"
              value={selectedTtsModel || ''}
              onChange={(e) => setSelectedTtsModel(e.target.value || null)}
              disabled={ttsModels.length === 0}
            >
              {ttsModels.length === 0
                ? <option value="">No TTS models available</option>
                : ttsModels.map((model) => (
                  <option key={`${model.runtime}:${model.id}`} value={model.id}>{model.name} ({model.runtime})</option>
                ))}
            </select>
          </Field>
        )}
        {mode === 'stt' ? (
          <>
            <Field label="Language">
              <select className="orch-select" value={params.language || 'auto'} onChange={(e) => setParams({ language: e.target.value })}>
                <option value="auto">Auto Detect</option>
                <option value="en">English</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
                <option value="it">Italian</option>
                <option value="pt">Portuguese</option>
                <option value="ru">Russian</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
                <option value="zh">Chinese</option>
              </select>
            </Field>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                id="translate"
                checked={params.translate || false}
                onChange={(e) => setParams({ translate: e.target.checked })}
              />
              <label htmlFor="translate" style={{ fontSize: 12, color: 'var(--text-1)' }}>Translate to English</label>
            </div>
          </>
        ) : (
          <>
            <Field label={`Speed: ${params.speed || 1.0}x`}>
              <input
                type="range" min="0.5" max="2" step="0.1"
                value={params.speed || 1.0}
                onChange={(e) => setParams({ speed: parseFloat(e.target.value) })}
                style={{ width: '100%' }}
              />
            </Field>
            <Field label={`Pitch: ${params.pitch || 1.0}x`}>
              <input
                type="range" min="0.5" max="2" step="0.1"
                value={params.pitch || 1.0}
                onChange={(e) => setParams({ pitch: parseFloat(e.target.value) })}
                style={{ width: '100%' }}
              />
            </Field>
            <Field label="Output Format">
              <select
                className="orch-select"
                value={params.outputFormat || 'wav'}
                onChange={(e) => setParams({ outputFormat: e.target.value as 'mp3' | 'wav' | 'ogg' })}
              >
                <option value="wav">WAV</option>
                <option value="mp3">MP3</option>
                <option value="ogg">OGG</option>
              </select>
            </Field>
          </>
        )}
      </div>
    </div>
  );
}
