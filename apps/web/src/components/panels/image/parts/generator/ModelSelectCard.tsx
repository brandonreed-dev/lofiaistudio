import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { usePanelProvider } from '../../../shared/ProviderSelect';
import { Select } from '@/components/ui/input';

/**
 * Image model selector, scoped to the provider chosen above it. Selection
 * lives in `useModelStore.selectedModel['image']` so the generation hook and
 * the history entries agree on what produced an image.
 */
export function ModelSelectCard() {
  const { effectiveProvider, providerModels } = usePanelProvider('image');
  const selectedModelId = useModelStore((s) => s.selectedModel['image']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);

  return (
    <Field label="Image Model">
      <Select
        value={providerModels.some((m) => m.id === selectedModelId) ? (selectedModelId ?? '') : ''}
        disabled={!effectiveProvider}
        onChange={(e) => {
          const modelId = e.target.value || null;
          setSelectedModel('image', modelId);
          if (!modelId) return;
          // Keep provider + model consistent when the model carries a runtime.
          const model = providerModels.find((m) => m.id === modelId);
          if (model) setSelectedProvider('image', model.runtime);
        }}
      >
        <option value="">{effectiveProvider ? 'Select an image model…' : 'Choose a provider first'}</option>
        {providerModels.map((m) => (
          <option key={`${m.runtime}:${m.id}`} value={m.id}>
            {m.name}
            {m.status === 'loaded' ? ' (loaded)' : ''}
          </option>
        ))}
      </Select>
      {effectiveProvider && providerModels.length === 0 && (
        <span className="text-xs text-[var(--text-2)]">
          No image models for this provider yet — load a checkpoint in the runtime (or pick another provider).
        </span>
      )}
    </Field>
  );
}
