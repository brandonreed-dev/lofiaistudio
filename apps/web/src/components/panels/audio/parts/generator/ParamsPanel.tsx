import { useMemo } from 'react';
import { X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import { ProviderSelect } from '../../../shared/ProviderSelect';
import { useAudioModelLists } from '../../hooks/useAudioModels';
import type { ProviderId } from '@lofiaistudio/shared';

interface ParamsPanelProps {
  onClose: () => void;
}

/**
 * Mode-specific provider, model and parameter controls.
 *
 * Provider comes first (per mode — STT and TTS keep independent choices), the
 * model list is scoped to it, and the visible parameters follow the runtime:
 * the built-in/Qwen3 engines expose speed/pitch/translate, while Unsloth only
 * honours language (STT) and always returns WAV (TTS).
 */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const mode = useAudioStore((s) => s.mode);
  const params = useAudioStore((s) => s.params);
  const setParams = useAudioStore((s) => s.setParams);
  const { sttModels, ttsModels } = useAudioModelLists();
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const setSelectedSttModel = useAudioStore((s) => s.setSelectedSttModel);
  const setSelectedTtsModel = useAudioStore((s) => s.setSelectedTtsModel);
  const sttProvider = useAudioStore((s) => s.sttProvider);
  const setSttProvider = useAudioStore((s) => s.setSttProvider);
  const ttsProvider = useAudioStore((s) => s.ttsProvider);
  const setTtsProvider = useAudioStore((s) => s.setTtsProvider);

  const isStt = mode === 'stt';
  const kindModels = isStt ? sttModels : ttsModels;
  const selectedModel = isStt ? selectedSttModel : selectedTtsModel;
  const setSelectedModel = isStt ? setSelectedSttModel : setSelectedTtsModel;
  const provider = isStt ? sttProvider : ttsProvider;
  const setProvider = isStt ? setSttProvider : setTtsProvider;

  // Fall back to the runtime that owns the selected model so sessions saved
  // before providers existed keep working.
  const effectiveProvider =
    provider ?? kindModels.find((model) => model.id === selectedModel)?.runtime ?? null;
  const isUnsloth = effectiveProvider === 'unsloth';

  // Only runtimes that actually advertise a model of this kind are offered.
  const availableProviders = useMemo(
    () => Array.from(new Set(kindModels.map((model) => model.runtime))) as ProviderId[],
    [kindModels],
  );

  // With no provider picked yet, list everything so the panel still works on a
  // directory hiccup; otherwise scope to the provider.
  const visibleModels = effectiveProvider
    ? kindModels.filter((model) => model.runtime === effectiveProvider)
    : kindModels;

  const handleProviderChange = (next: ProviderId | null) => {
    setProvider(next);
    setSelectedModel(null);
    if (!next) return;
    const first = kindModels.find((model) => model.runtime === next);
    if (first) setSelectedModel(first.id);
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ProviderSelect
          modality="audio"
          label={isStt ? 'STT Provider' : 'TTS Provider'}
          value={effectiveProvider as ProviderId | null}
          onChange={handleProviderChange}
          only={availableProviders}
        />
        <Field label={isStt ? 'STT Model' : 'TTS Model'}>
          <select
            className="orch-select"
            value={visibleModels.some((model) => model.id === selectedModel) ? selectedModel || '' : ''}
            onChange={(e) => setSelectedModel(e.target.value || null)}
            disabled={visibleModels.length === 0}
          >
            {visibleModels.length === 0
              ? <option value="">No {isStt ? 'STT' : 'TTS'} models available</option>
              : visibleModels.map((model) => (
                <option key={`${model.runtime}:${model.id}`} value={model.id}>{model.name}</option>
              ))}
          </select>
        </Field>
        {isStt ? (
          <>
            <Field label="Language" hint={isUnsloth ? 'Unsloth detects the language when set to Auto' : undefined}>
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
            {!isUnsloth && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  id="translate"
                  checked={params.translate || false}
                  onChange={(e) => setParams({ translate: e.target.checked })}
                />
                <label htmlFor="translate" style={{ fontSize: 12, color: 'var(--text-1)' }}>Translate to English</label>
              </div>
            )}
          </>
        ) : (
          <>
            {!isUnsloth && (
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
              </>
            )}
            {isUnsloth ? (
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                Unsloth TTS always returns WAV and manages pacing internally.
              </span>
            ) : (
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
