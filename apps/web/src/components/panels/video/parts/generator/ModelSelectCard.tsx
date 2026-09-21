import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';

/** Video model selector. Selection lives in `useModelStore.selectedModel['video']`. */
export function ModelSelectCard() {
  const videoList = useModelStore((s) => s.models['video']);
  const selectedModelId = useModelStore((s) => s.selectedModel['video']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  return (
    <Field label="Video Model">
      <select
        className="orch-input"
        value={selectedModelId ?? ''}
        onChange={(e) => setSelectedModel('video', e.target.value || null)}
      >
        <option value="">Select a video model...</option>
        {videoList.map((m) => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
      {videoList.length === 0 && (
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          No video models detected. Install a Wan diffusion model in ComfyUI's models/diffusion_models folder.
        </span>
      )}
    </Field>
  );
}
