import { SlidersHorizontal, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useModel3DStore, MODEL3D_PRESET_CONFIGS } from '@/stores/model3dStore';
import type { Model3DFormat } from '../../types';

const DEFAULT_STEPS = 25;

interface ParamsPanelProps {
  onClose: () => void;
}

/** Generation parameters with quality presets. Params state lives in the store. */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title"><SlidersHorizontal size={14} />Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {MODEL3D_PRESET_CONFIGS.map((preset) => {
            const active = params.steps === preset.params.steps && params.cfgScale === preset.params.cfgScale;
            return (
              <button
                key={preset.id}
                className={`orch-btn xs${active ? '' : ' ghost'}`}
                onClick={() => setParams(preset.params)}
                style={active ? { background: 'var(--accent)', color: '#fff' } : undefined}
                title={preset.name}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <Field label="Steps">
          <input
            className="orch-input"
            type="number"
            min={1}
            max={100}
            value={params.steps ?? DEFAULT_STEPS}
            onChange={(e) => setParams({ steps: Number(e.target.value) })}
          />
        </Field>
        <Field label="CFG Scale">
          <input
            className="orch-input"
            type="number"
            step="0.5"
            min={1}
            max={20}
            value={params.cfgScale ?? 7.5}
            onChange={(e) => setParams({ cfgScale: Number(e.target.value) })}
          />
        </Field>
        <Field label="Format">
          <select
            className="orch-select"
            value={params.format ?? 'glb'}
            onChange={(e) => setParams({ format: e.target.value as Model3DFormat })}
          >
            <option value="glb">GLB</option>
            <option value="obj">OBJ</option>
            <option value="ply">PLY</option>
            <option value="splat">Splat</option>
          </select>
        </Field>
        <Field label="Texture Resolution">
          <select
            className="orch-select"
            value={params.textureResolution ?? 1024}
            onChange={(e) => setParams({ textureResolution: Number(e.target.value) })}
          >
            <option value={512}>512</option>
            <option value={1024}>1024</option>
            <option value={2048}>2048</option>
          </select>
        </Field>
        <Field label="Octree Resolution" hint="Hunyuan3D workflows (mesh density)">
          <select
            className="orch-select"
            value={params.octreeResolution ?? 256}
            onChange={(e) => setParams({ octreeResolution: Number(e.target.value) })}
          >
            <option value={128}>128 — fast</option>
            <option value={256}>256 — default</option>
            <option value={320}>320 — detailed</option>
            <option value={512}>512 — maximum</option>
          </select>
        </Field>
        <Field label="Mesh Threshold" hint="VoxelToMesh iso-surface (higher = tighter)">
          <select
            className="orch-select"
            value={params.meshThreshold ?? 0.6}
            onChange={(e) => setParams({ meshThreshold: Number(e.target.value) })}
          >
            <option value={0.4}>0.4 — fuller surface</option>
            <option value={0.6}>0.6 — default</option>
            <option value={0.8}>0.8 — tighter surface</option>
          </select>
        </Field>
        <Field label="Seed">
          <input
            className="orch-input"
            type="number"
            value={params.seed ?? ''}
            onChange={(e) => setParams({ seed: e.target.value === '' ? undefined : Number(e.target.value) })}
            placeholder="Random"
          />
        </Field>
      </div>
    </div>
  );
}
