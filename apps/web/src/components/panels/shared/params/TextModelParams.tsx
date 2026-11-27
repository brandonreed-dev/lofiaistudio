import { useEffect, useId, useMemo } from 'react';
import { useChatModels } from '@/lib/queries/models';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useProviders } from '@/lib/queries/providers';
import { defined } from '@lofiaistudio/shared';
import type { ProviderDescriptor, ProviderId, TextGenerationParams } from '@lofiaistudio/shared';
import { textParamSchema, type TextParamField } from './textRuntimeParams';

/**
 * The text-modality model picker and its sampling controls — the provider
 * dropdown, the model dropdown and the schema-driven parameter fields.
 *
 * Extracted from the chat panel's `TextParamsPanel` so the Chat, Inbox and
 * Calendar panels offer the *same* control over the model they run on. It owns
 * nothing but the reading and writing of the shared text selection
 * (`modelStore.selectedProvider/selectedModel.text`) and the shared text
 * parameters (`chatStore.parameters`), which is exactly what the server receives
 * with every text request — so a change here is a change to what actually runs.
 */

/** Small helper: is this provider descriptor a cloud provider? */
export function isCloudProvider(provider: ProviderDescriptor | null): boolean {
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
  // Called before the branch below so the hook order stays stable; the range
  // branch needs it because a raw <input> cannot take the id from `Field`'s
  // context the way the Input/Select primitives do.
  const rangeId = useId();

  if (field.control === 'number') {
    const isSeed = field.key === 'seed';
    return (
      <Field label={field.label} {...defined('hint', field.hint)}>
        <div className="flex gap-1.5">
          <Input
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
    <Field
      label={`${field.label}: ${(shown ?? 0).toFixed(decimals)}`}
      {...defined('hint', field.hint)}
      htmlFor={rangeId}
    >
      <input
        id={rangeId}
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
 * The provider → model → parameters column, shared by the Chat, Inbox and
 * Calendar panels. Renders as a plain stack of fields so the caller owns the
 * surrounding card (the chat panel's params card, or a drawer body).
 */
export function TextModelParams() {
  const parameters = useChatStore((s) => s.parameters);
  const setParameters = useChatStore((s) => s.setParameters);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  // Chat models only: an embedding GGUF shares the modality but cannot answer.
  const { data: textModels = [] } = useChatModels('text');

  // Provider directory + selection (chosen before the model).
  const { data: providers = [], isLoading: providersLoading } = useProviders('text');
  const selectedProvider = useModelStore((s) => s.selectedProvider.text);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);
  const cloudModels = useModelStore((s) => s.cloudModels);
  const cloudModelsDegraded = useModelStore((s) => s.cloudModelsDegraded);
  const cloudModelsLoading = useModelStore((s) => s.cloudModelsLoading);
  const fetchCloudModels = useModelStore((s) => s.fetchCloudModels);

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

  const handleProviderChange = (value: string) => {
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

    // Local providers: preselect a usable model so generation keeps working.
    const forProvider = textModels.filter((m) => m.runtime === next);
    const first = forProvider.find((m) => m.status === 'loaded') ?? forProvider[0];
    if (first) setSelectedModel('text', first.id);
  };

  /** Local model options, scoped to the selected provider. */
  const modelSelect = (
    <Select
      value={providerModels.some((m) => m.id === selectedTextModel) ? (selectedTextModel ?? '') : ''}
      disabled={!selectedProvider}
      onChange={(e) => {
        const modelId = e.target.value || null;
        setSelectedModel('text', modelId);
        if (!modelId) return;
        const model = textModels.find((m) => m.id === modelId);
        // Keep provider + model consistent when the model carries a runtime.
        if (model) setSelectedProvider('text', model.runtime as ProviderId);
      }}
    >
      <option value="">{selectedProvider ? 'Select a model…' : 'Choose a provider first'}</option>
      {providerModels.map((m) => (
        <option key={`${m.runtime}:${m.id}`} value={m.id}>
          {m.name}
          {m.status === 'loaded' ? ' (loaded)' : ''}
        </option>
      ))}
    </Select>
  );

  return (
    <>
      <Field label="Provider">
        <Select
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
        </Select>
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
              <Input
                className="flex-1"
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
                ? `${cloudModelList.length} model${cloudModelList.length === 1 ? '' : 's'} available${
                    selectedProvider && cloudModelsDegraded[selectedProvider]
                      ? ' (offline list — type a model id to be exact)'
                      : ''
                  }`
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

      {/* Local engines allocate the context window themselves; cloud APIs manage their own. */}
      {activeProvider?.kind === 'local' && (
        <Field
          label={`Context Length${parameters.contextLength ? `: ${parameters.contextLength.toLocaleString()} tokens` : ': engine default'}`}
          hint="How many tokens of history the engine keeps in memory. Bigger = more skills, tools and conversation fit; the server clamps to the model's declared limit. Leave unset for the engine default."
        >
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={4096}
              max={262144}
              step={4096}
              value={parameters.contextLength ?? 4096}
              onChange={(e) => setParameters({ contextLength: Number(e.target.value) })}
              className="flex-1"
              aria-label="Context length"
            />
            {parameters.contextLength !== undefined && (
              <button
                type="button"
                onClick={() => setParameters({ contextLength: undefined } as unknown as Partial<TextGenerationParams>)}
                className="inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
              >
                Auto
              </button>
            )}
          </div>
        </Field>
      )}
    </>
  );
}
