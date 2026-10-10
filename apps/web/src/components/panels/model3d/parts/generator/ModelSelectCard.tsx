import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { useModels } from '@/lib/queries/models';
import { Select } from '@/components/ui/input';

/** 3D model selector. Selection lives in `useModelStore.selectedModel['3d']`. */
export function ModelSelectCard() {
  const { data: model3DList = [] } = useModels('3d');
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  return (
    <Field label="3D Model">
      <Select value={selectedModelId ?? ''} onChange={(e) => setSelectedModel('3d', e.target.value || null)}>
        <option value="">Select a 3D model...</option>
        {model3DList.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </Select>
      {model3DList.length === 0 && (
        <span className="text-xs text-[var(--text-2)]">
          No 3D models detected. Install a 3D generation custom node pack (e.g. Trellis, Hunyuan3D) in ComfyUI.
        </span>
      )}
    </Field>
  );
}
