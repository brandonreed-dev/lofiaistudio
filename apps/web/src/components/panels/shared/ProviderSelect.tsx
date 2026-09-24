import { useCallback, useEffect, useMemo } from 'react';
import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { RUNTIME_LABELS, type Modality, type ProviderId, type RuntimeType } from '@lofiaistudio/shared';

/**
 * Provider selection shared by the image/video/audio generator panels — the
 * same "pick the provider *before* the model" flow the chat panel uses, so a
 * model id that exists on two runtimes can never resolve ambiguously.
 *
 * Only local runtimes are listed: the image/video/audio generation routes
 * resolve models through local adapters (cloud image/video/audio providers are
 * not routed by those panels yet), so a cloud entry would be a dead option.
 * The list still comes from `GET /api/providers?modality=…`, which means a new
 * local runtime (like Unsloth) shows up here automatically.
 */

interface ProviderSelectProps {
  modality: Modality;
  value: ProviderId | null;
  onChange: (provider: ProviderId | null) => void;
  label?: string;
  /** Optional allow-list of provider ids (e.g. only STT-capable runtimes). */
  only?: readonly ProviderId[];
}

/** Controlled provider dropdown with a connectivity chip. */
export function ProviderSelect({
  modality,
  value,
  onChange,
  label = 'Provider',
  only,
}: ProviderSelectProps) {
  const providers = useModelStore((s) => s.providers);
  const providersLoading = useModelStore((s) => s.providersLoading);
  const fetchProviders = useModelStore((s) => s.fetchProviders);

  useEffect(() => {
    void fetchProviders(modality);
  }, [fetchProviders, modality]);

  const options = useMemo(
    () =>
      providers
        .filter((provider) => provider.kind === 'local')
        .filter((provider) => !only || only.includes(provider.id)),
    [providers, only],
  );
  const active = providers.find((provider) => provider.id === value) ?? null;

  return (
    <Field label={label}>
      <select
        className="orch-select"
        value={value ?? ''}
        onChange={(e) => onChange((e.target.value || null) as ProviderId | null)}
        disabled={providersLoading && providers.length === 0}
      >
        <option value="">Select a provider…</option>
        {options.map((provider) => (
          <option key={provider.id} value={provider.id}>
            {RUNTIME_LABELS[provider.id as RuntimeType] ?? provider.name}
            {provider.connected ? '' : ' — offline'}
            {provider.modelCount ? ` (${provider.modelCount})` : ''}
          </option>
        ))}
      </select>
      {active && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-3)' }}>
          <span className={`orch-chip ${active.connected ? 'green' : 'amber'}`}>
            {active.connected ? 'Connected' : 'Offline'}
          </span>
          {active.endpoint}
        </div>
      )}
    </Field>
  );
}

/**
 * Provider state for one modality: the effective selection (falling back to
 * the runtime that owns the already-selected model, so older sessions keep
 * working), the models scoped to it, and a change handler that clears the
 * model and preselects a usable one from the new provider.
 */
export function usePanelProvider(modality: Modality) {
  const selectedProvider = useModelStore((s) => s.selectedProvider[modality]);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);
  const models = useModelStore((s) => s.models[modality]);
  const selectedModel = useModelStore((s) => s.selectedModel[modality]);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  const effectiveProvider =
    selectedProvider ?? models.find((model) => model.id === selectedModel)?.runtime ?? null;

  const providerModels = useMemo(
    () => (effectiveProvider ? models.filter((model) => model.runtime === effectiveProvider) : []),
    [models, effectiveProvider],
  );

  const changeProvider = useCallback(
    (next: ProviderId | null) => {
      setSelectedProvider(modality, next);
      // A model from the previous provider is never valid for the new one.
      setSelectedModel(modality, null);
      if (!next) return;
      const forProvider = models.filter((model) => model.runtime === next);
      const first = forProvider.find((model) => model.status === 'loaded') ?? forProvider[0];
      if (first) setSelectedModel(modality, first.id);
    },
    [models, modality, setSelectedProvider, setSelectedModel],
  );

  return { effectiveProvider, providerModels, changeProvider };
}
