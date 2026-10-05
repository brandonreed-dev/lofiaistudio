import { useState } from 'react';
import { SlidersHorizontal, Save, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';
import { ProviderSelect, usePanelProvider } from '../../../shared/ProviderSelect';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';
import { VideoTemplateSaveDialog } from '../templates/VideoTemplateSaveDialog';
import { applyVideoTemplate } from '../templates/applyVideoTemplate';

interface ParamsPanelProps {
  onClose: () => void;
}

/**
 * Generation parameters, provider-first:
 *   Provider → Model → Workflow (ComfyUI only) → provider-specific settings.
 *
 * Every value is injected into the executed graph by node class, so the hints
 * name the node input each field drives; Unsloth instead maps them onto its
 * diffusion-video request (`num_frames`, `guidance`, …).
 */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const params = useVideoStore((s) => s.params);
  const setParams = useVideoStore((s) => s.setParams);
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const { effectiveProvider, changeProvider } = usePanelProvider('video');

  const isComfy = effectiveProvider === 'comfyui';
  const isUnsloth = effectiveProvider === 'unsloth';
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const config = savedConfigs.find((c) => c.id === id);
    if (config) applyVideoTemplate(config);
    setSelectedTemplateId('');
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title"><SlidersHorizontal size={14} />Parameters</div>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Field label="Templates">
          <select
            className="orch-select"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={savedConfigs.length === 0}
          >
            <option value="">
              {savedConfigs.length === 0 ? 'No saved templates' : 'Select a template…'}
            </option>
            {savedConfigs.map((config) => (
              <option key={config.id} value={config.id}>{config.name}</option>
            ))}
          </select>
        </Field>

        <ProviderSelect modality="video" value={effectiveProvider} onChange={changeProvider} />
        <ModelSelectCard />
        {isComfy && <WorkflowCard />}
        {isUnsloth && (
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            Unsloth runs its own built-in video graph — no workflow selection needed.
          </span>
        )}
        <Field label="Width" hint={isUnsloth ? 'Frame width (Unsloth resolution preset)' : 'Latent size (Wan22ImageToVideoLatent.width)'}>
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.width || 768} onChange={(e) => setParams({ width: parseInt(e.target.value, 10) || 768 })} />
        </Field>
        <Field label="Height" hint={isUnsloth ? 'Frame height (Unsloth resolution preset)' : 'Latent size (Wan22ImageToVideoLatent.height)'}>
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.height || 512} onChange={(e) => setParams({ height: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label={`Frames: ${params.frames || 81}`} hint={isUnsloth ? 'num_frames (family temporal lattice)' : 'Wan22ImageToVideoLatent.length'}>
          <input type="range" min={8} max={241} step={1} value={params.frames || 81} onChange={(e) => setParams({ frames: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`FPS: ${params.fps || 20}`} hint={isUnsloth ? 'Playback frame rate' : 'CreateVideo.fps'}>
          <input type="range" min={8} max={60} step={1} value={params.fps || 20} onChange={(e) => setParams({ fps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field label={`Steps: ${params.steps || 15}`} hint={isUnsloth ? 'Unsloth denoising steps (1–100)' : 'KSampler.steps'}>
          <input type="range" min={1} max={isUnsloth ? 100 : 50} value={params.steps || 15} onChange={(e) => setParams({ steps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field
          label={`${isUnsloth ? 'Guidance' : 'CFG Scale'}: ${params.cfgScale ?? 5}`}
          hint={isUnsloth ? 'Classifier-free guidance (0–20 on Unsloth)' : 'KSampler.cfg'}
        >
          <input type="range" min={isUnsloth ? 0 : 1} max={20} step={0.5} value={params.cfgScale ?? 5} onChange={(e) => setParams({ cfgScale: parseFloat(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        {isComfy && (
          <>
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
          </>
        )}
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

        <button
          className="orch-btn primary"
          onClick={() => setShowSaveTemplate(true)}
          style={{ marginTop: 4 }}
        >
          <Save size={14} />Save Template
        </button>

        <VideoTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}

