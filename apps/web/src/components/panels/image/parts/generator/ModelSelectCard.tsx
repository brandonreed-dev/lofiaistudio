import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';

/** Image model selector. Selection lives in `useModelStore.selectedModel['image']`. */
export function ModelSelectCard() {
  const imageList = useModelStore((s) => s.models['image']);
  const selectedModelId = useModelStore((s) => s.selectedModel['image']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  return (
    <Field label="Image Model">
      <select
        className="orch-input"
        value={selectedModelId ?? ''}
        onChange={(e) => setSelectedModel('image', e.target.value || null)}
      >
        <option value="">Select an image model...</option>
        {imageList.map((m) => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
      {imageList.length === 0 && (
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          No image models detected. Install a checkpoint in ComfyUI's models/checkpoints folder.
        </span>
      )}
    </Field>
  );
}