import { X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';

interface ParamsPanelProps {
  onClose: () => void;
}

/** Generation parameters. Params state lives in the store. */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const params = useVideoStore((s) => s.params);
  const setParams = useVideoStore((s) => s.setParams);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Width">
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.width || 512} onChange={(e) => setParams({ width: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label="Height">
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.height || 512} onChange={(e) => setParams({ height: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label={`Frames: ${params.frames || 81}`}>
          <input type="range" min={8} max={241} step={1} value={params.frames || 81} onChange={(e) => setParams({ frames: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`FPS: ${params.fps || 24}`}>
          <input type="range" min={8} max={60} step={1} value={params.fps || 24} onChange={(e) => setParams({ fps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`Steps: ${params.steps || 20}`}>
          <input type="range" min={1} max={50} value={params.steps || 20} onChange={(e) => setParams({ steps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`CFG Scale: ${params.cfgScale || 7.5}`}>
          <input type="range" min={1} max={20} step={0.5} value={params.cfgScale || 7.5} onChange={(e) => setParams({ cfgScale: parseFloat(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label="Sampler">
          <select className="orch-select" value={params.sampler || 'euler'} onChange={(e) => setParams({ sampler: e.target.value })}>
            <option value="euler">Euler</option>
            <option value="euler_a">Euler Ancestral</option>
            <option value="dpmpp_2m">DPM++ 2M</option>
            <option value="ddim">DDIM</option>
          </select>
        </Field>
      </div>
    </div>
  );
}
