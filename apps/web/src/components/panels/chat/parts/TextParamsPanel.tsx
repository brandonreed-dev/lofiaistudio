import { useCallback, useEffect, useMemo, useState } from 'react';
import { Field } from '../../../ui/field.js';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { summarizeChatSession } from '@/lib/services/chatService';
import { RUNTIME_LABELS, type ProviderDescriptor, type ProviderId } from '@lofiaistudio/shared';

/** Small helper: is this provider descriptor a cloud provider? */
function isCloudProvider(provider: ProviderDescriptor | null): boolean {
  return provider?.kind === 'cloud';
}

/**
 * Parameters sidebar for the chat tab. Owns the (session-local) summary
 * state; everything else comes from the stores. Zero props.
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
  const currentSessionId = useChatStore((s) => s.currentSessionId);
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

  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);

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

  const handleSummarize = useCallback(async () => {
    if (!currentSessionId || summarizing) return;
    setSummarizing(true);
    setSummary(null);
    try {
      setSummary(await summarizeChatSession(currentSessionId));
    } catch {
      // ignore — the summary simply stays empty
    }
    setSummarizing(false);
  }, [currentSessionId, summarizing]);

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

        <Field label="Temperature">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="range" min="0" max="2" step="0.1" value={parameters.temperature || 0.7}
              onChange={(e) => setParameters({ temperature: parseFloat(e.target.value) })}
              style={{ flex: 1 }} />
            <span style={{ fontSize: 12, minWidth: 26 }}>{(parameters.temperature || 0.7).toFixed(1)}</span>
          </div>
        </Field>

        <Field label="Max Tokens">
          <input className="orch-input" type="number" value={parameters.maxTokens || 2048}
            onChange={(e) => setParameters({ maxTokens: parseInt(e.target.value) || 2048 })} />
        </Field>

        <Field label="Top P">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="range" min="0" max="1" step="0.05" value={parameters.topP || 0.9}
              onChange={(e) => setParameters({ topP: parseFloat(e.target.value) })}
              style={{ flex: 1 }} />
            <span style={{ fontSize: 12, minWidth: 26 }}>{(parameters.topP || 0.9).toFixed(2)}</span>
          </div>
        </Field>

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

        {/* Summarization */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Session Summary</span>
            <button className="orch-btn xs" onClick={handleSummarize}>
              {summarizing ? 'Summarizing...' : 'Summarize'}
            </button>
          </div>
          {summary && (
            <div style={{
              fontSize: 11, color: 'var(--text-2)', background: 'var(--bg-2)',
              border: '1px solid var(--border-c)', borderRadius: 6, padding: '6px 8px',
              lineHeight: 1.4,
            }}>{summary}</div>
          )}
        </div>        <div className="orch-memory-section">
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
      </div>
    </div>
  );
}
