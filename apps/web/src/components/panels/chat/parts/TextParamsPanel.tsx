import { useCallback, useEffect, useMemo, useState } from 'react';
import { useModels } from '@/lib/queries/models';
import { Save } from 'lucide-react';
import { Field } from '../../../ui/field';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useProviders } from '@/lib/queries/providers';
import {
  RUNTIME_LABELS,
  type ProviderDescriptor,
  type ProviderId,
  type TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { textParamSchema, type TextParamField } from './textRuntimeParams';
import { SESSION_SUMMARY_FORMATS, type SessionSummaryFormat } from '../types';
import { TextTemplateSaveDialog } from './TextTemplateSaveDialog';

/** Small helper: is this provider descriptor a cloud provider? */
function isCloudProvider(provider: ProviderDescriptor | null): boolean {
  return provider?.kind === 'cloud';
}

/** Decimal places implied by a slider step (0.05 → 2, 0.1 → 1, 1 → 0). */
function decimalsFor(step?: number): number {
  if (!step || step >= 1) return 0;
  const fraction = String(step).split('.')[1];
  return fraction ? fraction.length : 1;
}

/**
 * One schema-driven provider parameter. Only the fields the selected runtime
 * actually honours are rendered by the parent; this component just handles the
 * control styles (slider with live label, number input, seed with Random).
 */
function SchemaParamField({
  field,
  value,
  onChange,
}: {
  field: TextParamField;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const shown = value ?? field.fallback;

  if (field.control === 'number') {
    const isSeed = field.key === 'seed';
    return (
      <Field label={field.label} {...defined('hint', field.hint)}>
        <div className="flex gap-1.5">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={field.min}
            max={field.max}
            value={shown ?? ''}
            placeholder={isSeed ? 'Random' : undefined}
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          {isSeed && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => onChange(Math.floor(Math.random() * 2147483647))}
            >
              Random
            </button>
          )}
        </div>
      </Field>
    );
  }

  const decimals = decimalsFor(field.step);
  return (
    <Field label={`${field.label}: ${(shown ?? 0).toFixed(decimals)}`} {...defined('hint', field.hint)}>
      <input
        type="range"
        min={field.min ?? 0}
        max={field.max ?? 1}
        step={field.step ?? 0.1}
        value={shown ?? 0}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full"
      />
    </Field>
  );
}

/**
 * Parameters sidebar for the chat tab. Owns the save-template dialog and the
 * session summary format placeholder; everything else comes from the stores.
 *
 * The provider selector comes *before* the model selector: a model id alone is
 * ambiguous once the same weights exist on two runtimes (or in the cloud), so
 * the chosen provider is sent with every chat request.
 */
export function TextParamsPanel() {
  const parameters = useChatStore((s) => s.parameters);
  const setParameters = useChatStore((s) => s.setParameters);
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const setSystemPrompt = useChatStore((s) => s.setSystemPrompt);
  const memory = useChatStore((s) => s.memory);
  const setMemory = useChatStore((s) => s.setMemory);
  const sttModel = useChatStore((s) => s.sttModel);
  const setSttModel = useChatStore((s) => s.setSttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const setTtsModel = useChatStore((s) => s.setTtsModel);
  const sessionSummaryFormat = useChatStore((s) => s.sessionSummaryFormat);
  const setSessionSummaryFormat = useChatStore((s) => s.setSessionSummaryFormat);
  const templates = useChatStore((s) => s.templates);
  const applyTemplate = useChatStore((s) => s.applyTemplate);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  const { data: audioModels = [] } = useModels('audio');
  const { data: textModels = [] } = useModels('text');

  // Provider directory + selection (chosen before the model).
  const { data: providers = [], isLoading: providersLoading } = useProviders('text');
  const selectedProvider = useModelStore((s) => s.selectedProvider.text);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);
  const cloudModels = useModelStore((s) => s.cloudModels);
  const cloudModelsDegraded = useModelStore((s) => s.cloudModelsDegraded);
  const cloudModelsLoading = useModelStore((s) => s.cloudModelsLoading);
  const fetchCloudModels = useModelStore((s) => s.fetchCloudModels);

  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const localProviders = useMemo(() => providers.filter((p) => p.kind === 'local'), [providers]);
  const cloudProviders = useMemo(() => providers.filter((p) => p.kind === 'cloud'), [providers]);
  const activeProvider = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? null,
    [providers, selectedProvider],
  );
  const cloudProviderSelected = isCloudProvider(activeProvider);

  // Default the provider to whatever already owns the selected model, so a
  // previously chosen model keeps working after this feature lands.
  useEffect(() => {
    if (selectedProvider || providers.length === 0) return;
    const currentModel = textModels.find((m) => m.id === selectedTextModel);
    const fallback =
      providers.find((p) => p.id === currentModel?.runtime) ??
      providers.find((p) => p.kind === 'local' && p.connected && (p.modelCount ?? 0) > 0) ??
      providers.find((p) => p.kind === 'local');
    if (fallback) setSelectedProvider('text', fallback.id);
  }, [selectedProvider, providers, textModels, selectedTextModel, setSelectedProvider]);

  // Load the catalog the first time a cloud provider is selected.
  useEffect(() => {
    if (!selectedProvider || !cloudProviderSelected) return;
    if (cloudModels[selectedProvider]) return;
    void fetchCloudModels(selectedProvider, 'text');
  }, [selectedProvider, cloudProviderSelected, cloudModels, fetchCloudModels]);

  /** Models the selected provider can actually serve. */
  const providerModels = useMemo(
    () => (selectedProvider ? textModels.filter((m) => m.runtime === selectedProvider) : []),
    [textModels, selectedProvider],
  );
  const cloudModelList = selectedProvider ? (cloudModels[selectedProvider] ?? []) : [];

  const handleProviderChange = useCallback(
    (value: string) => {
      const next = (value || null) as ProviderId | null;
      setSelectedProvider('text', next);
      // A model from the previous provider is never valid for the new one.
      setSelectedModel('text', null);
      if (!next) return;

      const descriptor = providers.find((p) => p.id === next);
      if (descriptor?.kind === 'cloud') {
        void fetchCloudModels(next, 'text');
        return;
      }

      // Local providers: preselect a usable model so chat keeps working.
      const forProvider = textModels.filter((m) => m.runtime === next);
      const first = forProvider.find((m) => m.status === 'loaded') ?? forProvider[0];
      if (first) setSelectedModel('text', first.id);
    },
    [providers, textModels, setSelectedProvider, setSelectedModel, fetchCloudModels],
  );

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const template = templates.find((t) => t.id === id);
    if (template) applyTemplate(template);
    setSelectedTemplateId('');
  };

  const sttModels = audioModels.filter((m) => m.type === 'stt');
  const ttsModels = audioModels.filter((m) => m.type === 'tts');

  /** Local model options, scoped to the selected provider. */
  const modelSelect = (
    <select
      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
      value={providerModels.some((m) => m.id === selectedTextModel) ? (selectedTextModel ?? '') : ''}
      disabled={!selectedProvider}
      onChange={(e) => {
        const modelId = e.target.value || null;
        setSelectedModel('text', modelId);
        if (!modelId) return;
        const model = textModels.find((m) => m.id === modelId);
        // Keep provider + model consistent when the model carries a runtime.
        if (model) setSelectedProvider('text', model.runtime);
      }}
    >
      <option value="">{selectedProvider ? 'Select a model…' : 'Choose a provider first'}</option>
      {providerModels.map((m) => (
        <option key={`${m.runtime}:${m.id}`} value={m.id}>
          {m.name}
          {m.status === 'loaded' ? ' (loaded)' : ''}
        </option>
      ))}
    </select>
  );

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit max-h-[calc(100vh-200px)] overflow-y-auto">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Parameters</div>
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        <Field label="Templates">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={templates.length === 0}
          >
            <option value="">{templates.length === 0 ? 'No saved templates' : 'Select a template…'}</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Provider">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={selectedProvider ?? ''}
            onChange={(e) => handleProviderChange(e.target.value)}
            disabled={providersLoading && providers.length === 0}
          >
            <option value="">Select a provider…</option>
            {localProviders.length > 0 && (
              <optgroup label="Local runtimes">
                {localProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.connected ? '' : ' — offline'}
                    {p.modelCount ? ` (${p.modelCount})` : ''}
                  </option>
                ))}
              </optgroup>
            )}
            {cloudProviders.length > 0 && (
              <optgroup label="Cloud providers">
                {cloudProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.connected ? '' : ' — no API key'}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {activeProvider && (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
              <span
                className={
                  activeProvider.connected
                    ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]'
                    : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'
                }
              >
                {activeProvider.connected ? 'Connected' : activeProvider.kind === 'cloud' ? 'No API key' : 'Offline'}
              </span>
              {activeProvider.kind === 'cloud'
                ? 'Add or rotate keys in Integrations → Cloud Providers.'
                : activeProvider.endpoint}
            </div>
          )}
        </Field>

        <Field label="Model">
          {cloudProviderSelected ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
                  list="cloud-model-options"
                  placeholder="e.g. gpt-4o, claude-3-5-sonnet-20241022"
                  value={selectedTextModel ?? ''}
                  onChange={(e) => setSelectedModel('text', e.target.value || null)}
                />
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                  title="Refresh cloud models"
                  disabled={cloudModelsLoading === selectedProvider}
                  onClick={() => selectedProvider && void fetchCloudModels(selectedProvider, 'text')}
                >
                  {cloudModelsLoading === selectedProvider ? '…' : '↻'}
                </button>
                <datalist id="cloud-model-options">
                  {cloudModelList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {cloudModelList.length > 0
                  ? `${cloudModelList.length} model${cloudModelList.length === 1 ? '' : 's'} available${selectedProvider && cloudModelsDegraded[selectedProvider] ? ' (offline list — type a model id to be exact)' : ''}`
                  : 'No catalog available — type the provider’s model id.'}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {modelSelect}
              {selectedProvider && providerModels.length === 0 && (
                <div className="text-[11px] text-[var(--text-3)]">
                  No models for this provider yet — pull/download one in Models → Catalog, or add an API key under
                  Integrations → Cloud Providers.
                </div>
              )}
            </div>
          )}
        </Field>

        {/* Provider-specific sampling controls: switching runtimes swaps the
            visible fields (llama.cpp/Ollama top-k + repeat penalty, Unsloth's
            min-p extension, the OpenAI subset for cloud providers). */}
        {textParamSchema(activeProvider).map((field) => (
          <SchemaParamField
            key={field.key}
            field={field}
            value={parameters[field.key]}
            onChange={(value) => setParameters({ [field.key]: value } as Partial<TextGenerationParams>)}
          />
        ))}

        <Field label="System Prompt">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Optional system prompt..."
          />
        </Field>

        <Field label="STT Model (Voice Input)">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={sttModel || ''}
            onChange={(e) => setSttModel(e.target.value || null)}
          >
            <option value="">Default STT Model</option>
            {sttModels.map((m) => (
              <option key={`${m.runtime}:${m.id}`} value={m.id}>
                {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}
              </option>
            ))}
          </select>
        </Field>

        <Field label="TTS Model (Voice Output)">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={ttsModel || ''}
            onChange={(e) => setTtsModel(e.target.value || null)}
          >
            <option value="">Default TTS Model</option>
            {ttsModels.map((m) => (
              <option key={`${m.runtime}:${m.id}`} value={m.id}>
                {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Session Summary">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={sessionSummaryFormat}
            onChange={(e) => setSessionSummaryFormat(e.target.value as SessionSummaryFormat)}
          >
            {SESSION_SUMMARY_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="mt-1 border-t border-[var(--border-c)] pt-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--text-3)]">Chat Memory</div>

          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-1)]">Enable Memory</span>
            <button
              className={
                memory.enabled
                  ? "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--accent)] after:left-[17px]"
                  : "relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-[''] bg-[var(--bg-4)] after:left-0.5"
              }
              onClick={() => setMemory({ enabled: !memory.enabled })}
            />
          </div>

          {memory.enabled && (
            <div className="flex flex-col gap-2.5">
              <Field label="Memory Mode">
                <select
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                  value={memory.mode}
                  onChange={(e) => setMemory({ mode: e.target.value as 'summary' | 'window' | 'hybrid' })}
                >
                  <option value="window">Window (last N messages)</option>
                  <option value="summary">Summary (compressed)</option>
                  <option value="hybrid">Hybrid (summary + window)</option>
                </select>
              </Field>

              <Field label="Window Size">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="10"
                    max="200"
                    step="10"
                    value={memory.windowSize}
                    onChange={(e) => setMemory({ windowSize: parseInt(e.target.value) })}
                    className="flex-1"
                  />
                  <span className="min-w-[30px] text-xs">{memory.windowSize}</span>
                </div>
              </Field>

              {memory.mode !== 'window' && (
                <Field label="Summary Frequency">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="5"
                      max="100"
                      step="5"
                      value={memory.summaryFrequency}
                      onChange={(e) => setMemory({ summaryFrequency: parseInt(e.target.value) })}
                      className="flex-1"
                    />
                    <span className="min-w-[30px] text-xs">Every {memory.summaryFrequency}</span>
                  </div>
                </Field>
              )}

              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {memory.mode === 'window' && `Only the last ${memory.windowSize} messages are included in context.`}
                {memory.mode === 'summary' &&
                  `Messages are periodically summarized and injected into the system prompt.`}
                {memory.mode === 'hybrid' && `Both a summary and the last ${memory.windowSize} messages are used.`}
              </div>
            </div>
          )}
        </div>

        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-1"
          onClick={() => setShowSaveTemplate(true)}
        >
          <Save size={14} />
          Save Template
        </button>

        <TextTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}
