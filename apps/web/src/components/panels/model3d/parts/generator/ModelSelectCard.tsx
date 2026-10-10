import { Field } from '@/components/ui/field';
import { useModelStore } from '@/stores';
import { useModels } from '@/lib/queries/models';

/** 3D model selector. Selection lives in `useModelStore.selectedModel['3d']`. */
export function ModelSelectCard() {
  const { data: model3DList = [] } = useModels('3d');
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  return (
    <Field label="3D Model">
      <select
        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
        value={selectedModelId ?? ''}
        onChange={(e) => setSelectedModel('3d', e.target.value || null)}
      >
        <option value="">Select a 3D model...</option>
        {model3DList.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      {model3DList.length === 0 && (
        <span className="text-xs text-[var(--text-2)]">
          No 3D models detected. Install a 3D generation custom node pack (e.g. Trellis, Hunyuan3D) in ComfyUI.
        </span>
      )}
    </Field>
  );
}
