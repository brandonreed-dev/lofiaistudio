import { Field } from '@/components/ui/field';
import { useModel3DStore } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';

/** 3D model selector. Selection lives in `useModelStore.selectedModel['3d']`. */
export function ModelSelectCard() {
  const model3DList = useModelStore((s) => s.models['3d']);
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const setSelectedModel = useModelStore((s) => s.setSelectedModel);

  return (
    <Field label="3D Model">
      <select
        className="orch-input"
        value={selectedModelId ?? ''}
        onChange={(e) => setSelectedModel('3d', e.target.value || null)}
      >
        <option value="">Select a 3D model...</option>
        {model3DList.map((m) => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
      {model3DList.length === 0 && (
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          No 3D models detected. Install a 3D generation custom node pack (e.g. Trellis, Hunyuan3D) in ComfyUI.
        </span>
      )}
    </Field>
  );
}
