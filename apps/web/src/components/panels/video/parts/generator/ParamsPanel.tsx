import { SlidersHorizontal, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';

interface ParamsPanelProps {
  onClose: () => void;
}

/**
 * Generation parameters for the video panel. Params state lives in the store;
 * every value here is injected into the executed graph by node class, so the
 * hints name the node input each field drives.
 */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const params = useVideoStore((s) => s.params);
  const setParams = useVideoStore((s) => s.setParams);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title"><SlidersHorizontal size={14} />Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Width" hint="Latent size (Wan22ImageToVideoLatent.width)">
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.width || 768} onChange={(e) => setParams({ width: parseInt(e.target.value, 10) || 768 })} />
        </Field>
        <Field label="Height" hint="Latent size (Wan22ImageToVideoLatent.height)">
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.height || 512} onChange={(e) => setParams({ height: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label={`Frames: ${params.frames || 81}`} hint="Wan22ImageToVideoLatent.length">
          <input type="range" min={8} max={241} step={1} value={params.frames || 81} onChange={(e) => setParams({ frames: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`FPS: ${params.fps || 20}`} hint="CreateVideo.fps">
          <input type="range" min={8} max={60} step={1} value={params.fps || 20} onChange={(e) => setParams({ fps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`Steps: ${params.steps || 15}`} hint="KSampler.steps">
          <input type="range" min={1} max={50} value={params.steps || 15} onChange={(e) => setParams({ steps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`CFG Scale: ${params.cfgScale || 5}`} hint="KSampler.cfg">
          <input type="range" min={1} max={20} step={0.5} value={params.cfgScale || 5} onChange={(e) => setParams({ cfgScale: parseFloat(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label="Sampler" hint="KSampler.sampler_name">
          <select className="orch-select" value={params.sampler || 'uni_pc'} onChange={(e) => setParams({ sampler: e.target.value })}>
            <option value="uni_pc">UniPC</option>
            <option value="uni_pc_bh2">UniPC BH2</option>
            <option value="euler">Euler</option>
            <option value="euler_a">Euler Ancestral</option>
            <option value="dpmpp_2m">DPM++ 2M</option>
            <option value="dpmpp_2m_sde">DPM++ 2M SDE</option>
            <option value="ddim">DDIM</option>
          </select>
        </Field>
        <Field label="Scheduler" hint="KSampler.scheduler">
          <select className="orch-select" value={params.scheduler || 'simple'} onChange={(e) => setParams({ scheduler: e.target.value })}>
            <option value="simple">Simple</option>
            <option value="normal">Normal</option>
            <option value="karras">Karras</option>
            <option value="sgm_uniform">SGM Uniform</option>
          </select>
        </Field>
        <Field label="Seed" hint="KSampler.seed">
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="orch-input"
              type="number"
              value={params.seed ?? ''}
              onChange={(e) => setParams({ seed: e.target.value ? parseInt(e.target.value) : undefined })}
              placeholder="Random"
            />
            <button className="orch-btn xs ghost" onClick={() => setParams({ seed: Math.floor(Math.random() * 2147483647) })}>Random</button>
          </div>
        </Field>
      </div>
    </div>
  );
}

