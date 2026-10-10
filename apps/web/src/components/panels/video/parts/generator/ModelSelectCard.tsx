import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { usePanelProvider } from '../../../shared/ProviderSelect';
import { Select } from '@/components/ui/input';

/**
 * Video model selector, scoped to the provider chosen above it. Selection
 * lives in `useModelStore.selectedModel['video']`.
 */
export function ModelSelectCard() {
  const { effectiveProvider, providerModels } = usePanelProvider('video');
  const selectedModelId = useModelStore((s) => s.selectedModel['video']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);

  return (
    <Field label="Video Model">
      <Select
        value={providerModels.some((m) => m.id === selectedModelId) ? (selectedModelId ?? '') : ''}
        disabled={!effectiveProvider}
        onChange={(e) => {
          const modelId = e.target.value || null;
          setSelectedModel('video', modelId);
          if (!modelId) return;
          // Keep provider + model consistent when the model carries a runtime.
          const model = providerModels.find((m) => m.id === modelId);
          if (model) setSelectedProvider('video', model.runtime);
        }}
      >
        <option value="">{effectiveProvider ? 'Select a video model…' : 'Choose a provider first'}</option>
        {providerModels.map((m) => (
          <option key={`${m.runtime}:${m.id}`} value={m.id}>
            {m.name}
            {m.status === 'loaded' ? ' (loaded)' : ''}
          </option>
        ))}
      </Select>
      {effectiveProvider && providerModels.length === 0 && (
        <span className="text-xs text-[var(--text-2)]">
          No video models for this provider yet — load a diffusion model in the runtime (or pick another provider).
        </span>
      )}
    </Field>
  );
}
