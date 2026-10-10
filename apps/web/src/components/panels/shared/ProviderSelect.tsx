import { useCallback, useMemo } from 'react';
import { useModels } from '@/lib/queries/models';
import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { useProviders } from '@/lib/queries/providers';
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
export function ProviderSelect({ modality, value, onChange, label = 'Provider', only }: ProviderSelectProps) {
  // Server state: fetched and cached per modality by the query itself.
  const { data: providers = [], isLoading: providersLoading } = useProviders(modality);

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
        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
          <span
            className={
              active.connected
                ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]'
                : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'
            }
          >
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
  const { data: models = [] } = useModels(modality);
  const selectedModel = useModelStore((s) => s.selectedModel[modality]);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  const effectiveProvider = selectedProvider ?? models.find((model) => model.id === selectedModel)?.runtime ?? null;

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
