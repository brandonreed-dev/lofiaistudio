import { useMemo, useState } from 'react';
import { Save, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import { useProviders } from '@/lib/queries/providers';
import { ProviderSelect } from '../../../shared/ProviderSelect';
import { useAudioModelLists } from '../../hooks/useAudioModels';
import { AudioTemplateSaveDialog } from '../templates/AudioTemplateSaveDialog';
import { audioTemplatesForMode } from '../templates/templateSummary';
import { RUNTIME_LABELS, type AudioDevice, type ProviderId } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';

interface ParamsPanelProps {
  onClose: () => void;
  /** Owned by the panel so the Ctrl/Cmd+S hotkey can open the save dialog too. */
  showSaveTemplate: boolean;
  setShowSaveTemplate: (show: boolean) => void;
}

/**
 * Mode-specific provider, model and parameter controls.
 *
 * Provider comes first (per mode — STT and TTS keep independent choices), the
 * model list is scoped to it, and the visible parameters follow the runtime:
 * the built-in/Qwen3 engines expose speed/pitch/translate, Unsloth only honours
 * language (STT) and always returns WAV (TTS), and the built-in transformers.js
 * engine additionally exposes its ONNX compute device.
 */
export function ParamsPanel({ onClose, showSaveTemplate, setShowSaveTemplate }: ParamsPanelProps) {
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
  const { data: providers = [] } = useProviders('audio');
  const savedConfigs = useAudioStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useAudioStore((s) => s.loadConfigIntoGenerator);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const isStt = mode === 'stt';

  // Only the current direction's templates are offered — an STT template's
  // params/models are meaningless for TTS (and vice-versa).
  const templates = useMemo(() => audioTemplatesForMode(savedConfigs, mode), [savedConfigs, mode]);

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const config = savedConfigs.find((c) => c.id === id);
    if (config) loadConfigIntoGenerator(config);
    setSelectedTemplateId('');
  };
  const kindModels = isStt ? sttModels : ttsModels;
  const selectedModel = isStt ? selectedSttModel : selectedTtsModel;
  const setSelectedModel = isStt ? setSelectedSttModel : setSelectedTtsModel;
  const provider = isStt ? sttProvider : ttsProvider;
  const setProvider = isStt ? setSttProvider : setTtsProvider;

  // Fall back to the runtime that owns the selected model so sessions saved
  // before providers existed keep working.
  const effectiveProvider = provider ?? kindModels.find((model) => model.id === selectedModel)?.runtime ?? null;
  const isUnsloth = effectiveProvider === 'unsloth';
  const isTransformers = effectiveProvider === 'transformers';

  // Only runtimes that advertise a model of this kind are offered — plus the
  // built-in transformers.js engine, which is compiled into the app and
  // downloads its ONNX models on demand. Without it a fresh install could never
  // select the built-in engine for text-to-speech (it has no model yet).
  const availableProviders = useMemo(
    () => Array.from(new Set<string>([...kindModels.map((model) => model.runtime), 'transformers'])) as ProviderId[],
    [kindModels],
  );

  // With no provider picked yet, list everything so the panel still works on a
  // directory hiccup; otherwise scope to the provider.
  const visibleModels = effectiveProvider
    ? kindModels.filter((model) => model.runtime === effectiveProvider)
    : kindModels;

  /**
   * Runtimes that cannot serve a request right now, for the model option labels.
   * `providers` is loaded for the audio modality by the ProviderSelect above, so
   * an offline wrapper (Qwen3 audio with its service down) is visible *before* a
   * request fails — otherwise every model looks equally usable in this list.
   */
  const offlineRuntimes = useMemo(
    () => new Set(providers.filter((entry) => !entry.connected).map((entry) => entry.id)),
    [providers],
  );

  const handleProviderChange = (next: ProviderId | null) => {
    setProvider(next);
    setSelectedModel(null);
    if (!next) return;
    const first = kindModels.find((model) => model.runtime === next);
    if (first) setSelectedModel(first.id);
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Parameters</div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onClose}
        >
          <X size={12} />
          Close
        </button>
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        <Field label="Templates">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={templates.length === 0}
          >
            <option value="">
              {templates.length === 0 ? `No saved ${isStt ? 'STT' : 'TTS'} templates` : 'Select a template…'}
            </option>
            {templates.map((config) => (
              <option key={config.id} value={config.id}>
                {config.name}
              </option>
            ))}
          </select>
        </Field>
        <ProviderSelect
          modality="audio"
          label={isStt ? 'STT Provider' : 'TTS Provider'}
          value={effectiveProvider as ProviderId | null}
          onChange={handleProviderChange}
          only={availableProviders}
        />
        <Field label={isStt ? 'STT Model' : 'TTS Model'}>
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={visibleModels.some((model) => model.id === selectedModel) ? selectedModel || '' : ''}
            onChange={(e) => setSelectedModel(e.target.value || null)}
            disabled={visibleModels.length === 0}
          >
            {visibleModels.length === 0 ? (
              <option value="">No {isStt ? 'STT' : 'TTS'} models available</option>
            ) : (
              visibleModels.map((model) => (
                <option key={`${model.runtime}:${model.id}`} value={model.id}>
                  {model.name} · {RUNTIME_LABELS[model.runtime] ?? model.runtime}
                  {offlineRuntimes.has(model.runtime) ? ' — offline' : ''}
                </option>
              ))
            )}
          </select>
        </Field>
        {visibleModels.length === 0 && effectiveProvider && (
          <span className="text-[11px] text-[var(--text-3)]">
            {isTransformers
              ? `No ${isStt ? 'speech-to-text' : 'text-to-speech'} ONNX model is installed yet — download one in Models → Catalog → Audio and it shows up here.`
              : 'No models for this provider yet.'}
          </span>
        )}
        {isTransformers && (
          <Field
            label="Compute Device"
            hint="Where the ONNX sessions run. GPU uses the platform accelerator (DirectML / WebGPU / CUDA) and falls back to CPU when it is unavailable."
          >
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={params.device || 'cpu'}
              onChange={(e) => setParams({ device: e.target.value as AudioDevice })}
            >
              <option value="cpu">CPU — most compatible (default)</option>
              <option value="gpu">GPU — use the accelerator</option>
              <option value="auto">Auto — prefer GPU, fall back to CPU</option>
            </select>
          </Field>
        )}
        {isStt ? (
          <>
            <Field
              label="Language"
              {...defined('hint', isUnsloth ? 'Unsloth detects the language when set to Auto' : undefined)}
            >
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={params.language || 'auto'}
                onChange={(e) => setParams({ language: e.target.value })}
              >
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
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="translate"
                  checked={params.translate || false}
                  onChange={(e) => setParams({ translate: e.target.checked })}
                />
                <label htmlFor="translate" className="text-xs text-[var(--text-1)]">
                  Translate to English
                </label>
              </div>
            )}
          </>
        ) : (
          <>
            {!isUnsloth && (
              <>
                <Field label={`Speed: ${params.speed || 1.0}x`}>
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.1"
                    value={params.speed || 1.0}
                    onChange={(e) => setParams({ speed: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </Field>
                {!isTransformers && (
                  <Field label={`Pitch: ${params.pitch || 1.0}x`}>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      value={params.pitch || 1.0}
                      onChange={(e) => setParams({ pitch: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </Field>
                )}
              </>
            )}
            {isUnsloth || isTransformers ? (
              <span className="text-[11px] text-[var(--text-3)]">
                {isUnsloth
                  ? 'Unsloth TTS always returns WAV and manages pacing internally.'
                  : 'The built-in engine always renders a WAV file: speed is applied by resampling and pitch is ignored.'}
              </span>
            ) : (
              <Field label="Output Format">
                <select
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-1"
          onClick={() => setShowSaveTemplate(true)}
        >
          <Save size={14} />
          Save Template
        </button>

        <AudioTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}
