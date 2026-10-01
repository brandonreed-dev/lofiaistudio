import { useCallback, useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { Field } from '../../../ui/field.js';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { RUNTIME_LABELS, type ProviderDescriptor, type ProviderId, type TextGenerationParams } from '@lofiaistudio/shared';
import { textParamSchema, type TextParamField } from './textRuntimeParams.js';
import { SESSION_SUMMARY_FORMATS, type SessionSummaryFormat } from '../types.js';
import { TextTemplateSaveDialog } from './TextTemplateSaveDialog.js';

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
function SchemaParamField({ field, value, onChange }: {
  field: TextParamField;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const shown = value ?? field.fallback;

  if (field.control === 'number') {
    const isSeed = field.key === 'seed';
    return (
      <Field label={field.label} hint={field.hint}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="orch-input"
            type="number"
            min={field.min}
            max={field.max}
            value={shown ?? ''}
            placeholder={isSeed ? 'Random' : undefined}
            onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
          />
          {isSeed && (
            <button
              className="orch-btn xs ghost"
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
    <Field label={`${field.label}: ${(shown ?? 0).toFixed(decimals)}`} hint={field.hint}>
      <input
        type="range"
        min={field.min ?? 0}
        max={field.max ?? 1}
        step={field.step ?? 0.1}
        value={shown ?? 0}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%' }}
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
  const audioModels = useModelStore((s) => s.models.audio);
  const textModels = useModelStore((s) => s.models.text);

  // Provider directory + selection (chosen before the model).
  const providers = useModelStore((s) => s.providers);
  const providersLoading = useModelStore((s) => s.providersLoading);
  const fetchProviders = useModelStore((s) => s.fetchProviders);
  const selectedProvider = useModelStore((s) => s.selectedProvider.text);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);
  const cloudModels = useModelStore((s) => s.cloudModels);
  const cloudModelsDegraded = useModelStore((s) => s.cloudModelsDegraded);
  const cloudModelsLoading = useModelStore((s) => s.cloudModelsLoading);
  const fetchCloudModels = useModelStore((s) => s.fetchCloudModels);

  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  useEffect(() => {
    void fetchProviders('text');
  }, [fetchProviders]);

  const localProviders = useMemo(() => providers.filter((p) => p.kind === 'local'), [providers]);
  const cloudProviders = useMemo(() => providers.filter((p) => p.kind === 'cloud'), [providers]);
  const activeProvider = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? null,
    [providers, selectedProvider]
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
    [textModels, selectedProvider]
  );
  const cloudModelList = selectedProvider ? cloudModels[selectedProvider] ?? [] : [];

  const handleProviderChange = useCallback((value: string) => {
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
  }, [providers, textModels, setSelectedProvider, setSelectedModel, fetchCloudModels]);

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
      className="orch-select"
      value={providerModels.some((m) => m.id === selectedTextModel) ? selectedTextModel ?? '' : ''}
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
      <option value="">
        {selectedProvider ? 'Select a model…' : 'Choose a provider first'}
      </option>
      {providerModels.map((m) => (
        <option key={`${m.runtime}:${m.id}`} value={m.id}>
          {m.name}{m.status === 'loaded' ? ' (loaded)' : ''}
        </option>
      ))}
    </select>
  );

  return (
    <div className="orch-card orch-params-panel">
      <div className="orch-card-header">
        <div className="orch-card-title">Parameters</div>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Templates">
          <select
            className="orch-select"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={templates.length === 0}
          >
            <option value="">
              {templates.length === 0 ? 'No saved templates' : 'Select a template…'}
            </option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </Field>

        <Field label="Provider">
          <select
            className="orch-select"
            value={selectedProvider ?? ''}
            onChange={(e) => handleProviderChange(e.target.value)}
            disabled={providersLoading && providers.length === 0}
          >
            <option value="">Select a provider…</option>
            {localProviders.length > 0 && (
              <optgroup label="Local runtimes">
                {localProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.connected ? '' : ' — offline'}{p.modelCount ? ` (${p.modelCount})` : ''}
                  </option>
                ))}
              </optgroup>
            )}
            {cloudProviders.length > 0 && (
              <optgroup label="Cloud providers">
                {cloudProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.connected ? '' : ' — no API key'}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {activeProvider && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-3)' }}>
              <span className={`orch-chip ${activeProvider.connected ? 'green' : 'amber'}`}>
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="orch-input"
                  list="cloud-model-options"
                  placeholder="e.g. gpt-4o, claude-3-5-sonnet-20241022"
                  value={selectedTextModel ?? ''}
                  onChange={(e) => setSelectedModel('text', e.target.value || null)}
                  style={{ flex: 1 }}
                />
                <button
                  className="orch-btn xs"
                  title="Refresh cloud models"
                  disabled={cloudModelsLoading === selectedProvider}
                  onClick={() => selectedProvider && void fetchCloudModels(selectedProvider, 'text')}
                >
                  {cloudModelsLoading === selectedProvider ? '…' : '↻'}
                </button>
                <datalist id="cloud-model-options">
                  {cloudModelList.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </datalist>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                {cloudModelList.length > 0
                  ? `${cloudModelList.length} model${cloudModelList.length === 1 ? '' : 's'} available${selectedProvider && cloudModelsDegraded[selectedProvider] ? ' (offline list — type a model id to be exact)' : ''}`
                  : 'No catalog available — type the provider’s model id.'}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {modelSelect}
              {selectedProvider && providerModels.length === 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                  No models for this provider yet — pull/download one in Models → Catalog,
                  or add an API key under Integrations → Cloud Providers.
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
          <textarea className="orch-textarea" rows={4} value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)} placeholder="Optional system prompt..." />
        </Field>

        <Field label="STT Model (Voice Input)">
          <select className="orch-select" value={sttModel || ''} onChange={(e) => setSttModel(e.target.value || null)}>
            <option value="">Default STT Model</option>
            {sttModels.map((m) => (
              <option key={`${m.runtime}:${m.id}`} value={m.id}>
                {m.name} · {RUNTIME_LABELS[m.runtime] ?? m.runtime}
              </option>
            ))}
          </select>
        </Field>

        <Field label="TTS Model (Voice Output)">
          <select className="orch-select" value={ttsModel || ''} onChange={(e) => setTtsModel(e.target.value || null)}>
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
            className="orch-select"
            value={sessionSummaryFormat}
            onChange={(e) => setSessionSummaryFormat(e.target.value as SessionSummaryFormat)}
          >
            {SESSION_SUMMARY_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
        </Field>
        <div className="orch-memory-section">
          <div className="orch-memory-section-title">Chat Memory</div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Enable Memory</span>
            <button
              className={`orch-toggle${memory.enabled ? ' on' : ''}`}
              onClick={() => setMemory({ enabled: !memory.enabled })}
            />
          </div>

          {memory.enabled && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Field label="Memory Mode">
                <select
                  className="orch-select"
                  value={memory.mode}
                  onChange={(e) => setMemory({ mode: e.target.value as 'summary' | 'window' | 'hybrid' })}
                >
                  <option value="window">Window (last N messages)</option>
                  <option value="summary">Summary (compressed)</option>
                  <option value="hybrid">Hybrid (summary + window)</option>
                </select>
              </Field>

              <Field label="Window Size">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="range"
                    min="10"
                    max="200"
                    step="10"
                    value={memory.windowSize}
                    onChange={(e) => setMemory({ windowSize: parseInt(e.target.value) })}
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 12, minWidth: 30 }}>{memory.windowSize}</span>
                </div>
              </Field>

              {memory.mode !== 'window' && (
                <Field label="Summary Frequency">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      type="range"
                      min="5"
                      max="100"
                      step="5"
                      value={memory.summaryFrequency}
                      onChange={(e) => setMemory({ summaryFrequency: parseInt(e.target.value) })}
                      style={{ flex: 1 }}
                    />
                    <span style={{ fontSize: 12, minWidth: 30 }}>Every {memory.summaryFrequency}</span>
                  </div>
                </Field>
              )}

              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                {memory.mode === 'window' && `Only the last ${memory.windowSize} messages are included in context.`}
                {memory.mode === 'summary' && `Messages are periodically summarized and injected into the system prompt.`}
                {memory.mode === 'hybrid' && `Both a summary and the last ${memory.windowSize} messages are used.`}
              </div>
            </div>
          )}
        </div>

        <button
          className="orch-btn primary"
          onClick={() => setShowSaveTemplate(true)}
          style={{ marginTop: 4 }}
        >
          <Save size={14} />Save Template
        </button>

        <TextTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}
