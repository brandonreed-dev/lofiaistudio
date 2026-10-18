import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/input';
import { useModelStore } from '@/stores';
import { usePanelProvider } from '../../../shared/ProviderSelect';

/**
 * 3D model selector, scoped to the provider chosen above it. Selection lives in
 * `useModelStore.selectedModel['3d']`, so the composer's Generate button and the
 * request's `runtime` read the same value.
 */
export function ModelSelectCard() {
  const { effectiveProvider, providerModels } = usePanelProvider('3d');
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);
  const setSelectedProvider = useModelStore((s) => s.setSelectedProvider);

  return (
    <Field label="3D Model">
      <Select
        value={providerModels.some((m) => m.id === selectedModelId) ? (selectedModelId ?? '') : ''}
        disabled={!effectiveProvider}
        onChange={(event) => {
          const modelId = event.target.value || null;
          setSelectedModel('3d', modelId);
          if (!modelId) return;
          // Keep provider + model consistent when the model carries a runtime.
          const model = providerModels.find((m) => m.id === modelId);
          if (model) setSelectedProvider('3d', model.runtime);
        }}
      >
        <option value="">{effectiveProvider ? 'Select a 3D model…' : 'Choose a provider first'}</option>
        {providerModels.map((model) => (
          <option key={`${model.runtime}:${model.id}`} value={model.id}>
            {model.name}
            {model.status === 'loaded' ? ' (loaded)' : ''}
          </option>
        ))}
      </Select>
      {effectiveProvider && providerModels.length === 0 && (
        <span className="text-xs text-[var(--text-2)]">
          No 3D models detected. Install a 3D generation node pack (Hunyuan3D, Trellis) in ComfyUI — the runtime scans
          for them on connect.
        </span>
      )}
    </Field>
  );
}
