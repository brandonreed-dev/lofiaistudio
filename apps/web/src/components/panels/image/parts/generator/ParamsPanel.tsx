import { useState } from 'react';
import { SlidersHorizontal, Save, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useImageStore, PRESET_CONFIGS } from '@/stores/imageStore';
import { ProviderSelect, usePanelProvider } from '../../../shared/ProviderSelect';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';
import { ImageTemplateSaveDialog } from '../templates/ImageTemplateSaveDialog';

interface ParamsPanelProps {
  onClose: () => void;
}

/**
 * Generation parameters, provider-first:
 *   Provider → Model → Workflow (ComfyUI only) → provider-specific settings.
 *
 * The visible controls follow the selected provider so the panel only offers
 * knobs the runtime honours: ComfyUI gets sampler/scheduler/quality presets,
 * Unsloth gets its guidance + batch-size knobs (its diffusion graph is built
 * in, so the workflow picker is not shown).
 */
export function ParamsPanel({ onClose }: ParamsPanelProps) {
  const params = useImageStore((s) => s.params);
  const setParams = useImageStore((s) => s.setParams);
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const { effectiveProvider, changeProvider } = usePanelProvider('image');

  const isComfy = effectiveProvider === 'comfyui';
  const isUnsloth = effectiveProvider === 'unsloth';
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const config = savedConfigs.find((c) => c.id === id);
    if (config) loadConfigIntoGenerator(config);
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

        <ProviderSelect modality="image" value={effectiveProvider} onChange={changeProvider} />
        <ModelSelectCard />
        {isComfy && <WorkflowCard />}
        {isUnsloth && (
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            Unsloth runs its own built-in diffusion graph — no workflow selection needed.
          </span>
        )}

        {isComfy && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {PRESET_CONFIGS.map((preset) => {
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
        )}
        <Field label="Width" hint={isUnsloth ? 'Multiple of 16 (256–2752 on Unsloth)' : 'Latent size (EmptyLatentImage.width)'}>
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.width || 512} onChange={(e) => setParams({ width: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label="Height" hint={isUnsloth ? 'Multiple of 16 (256–2752 on Unsloth)' : 'Latent size (EmptyLatentImage.height)'}>
          <input className="orch-input" type="number" min={64} max={2048} step={64} value={params.height || 512} onChange={(e) => setParams({ height: parseInt(e.target.value, 10) || 512 })} />
        </Field>
        <Field label={`Steps: ${params.steps || 20}`} hint={isUnsloth ? 'Unsloth denoising steps (1–100)' : 'KSampler.steps'}>
          <input type="range" min={1} max={isUnsloth ? 100 : 50} value={params.steps || 20} onChange={(e) => setParams({ steps: parseInt(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        <Field
          label={`${isUnsloth ? 'Guidance' : 'CFG Scale'}: ${params.cfgScale ?? 7.5}`}
          hint={isUnsloth ? 'Classifier-free guidance (0–20 on Unsloth)' : 'KSampler.cfg'}
        >
          <input type="range" min={isUnsloth ? 0 : 1} max={20} step={0.5} value={params.cfgScale ?? 7.5} onChange={(e) => setParams({ cfgScale: parseFloat(e.target.value) })} style={{ width: '100%' }} />
        </Field>
        {isUnsloth && (
          <Field label="Batch Size" hint="Images per forward pass (Unsloth batch_size, max 32)">
            <input className="orch-input" type="number" min={1} max={32} value={params.batchSize || 1} onChange={(e) => setParams({ batchSize: parseInt(e.target.value, 10) || 1 })} />
          </Field>
        )}
        {isComfy && (
          <>
            <Field label="Sampler">
              <select className="orch-select" value={params.sampler || 'euler'} onChange={(e) => setParams({ sampler: e.target.value })}>
                <option value="euler">Euler</option>
                <option value="euler_a">Euler Ancestral</option>
                <option value="dpmpp_2m">DPM++ 2M</option>
                <option value="dpmpp_2m_sde">DPM++ 2M SDE</option>
                <option value="ddim">DDIM</option>
              </select>
            </Field>
            <Field label="Scheduler" hint="KSampler.scheduler (injected into custom workflows)">
              <select className="orch-select" value={params.scheduler || 'normal'} onChange={(e) => setParams({ scheduler: e.target.value })}>
                <option value="normal">Normal</option>
                <option value="karras">Karras</option>
                <option value="simple">Simple</option>
                <option value="sgm_uniform">SGM Uniform</option>
              </select>
            </Field>
          </>
        )}
        <Field
          label="Denoise Strength"
          hint={isUnsloth ? 'Image-to-image only (Unsloth strength)' : 'Image-to-image only (KSampler.denoise)'}
        >
          <input className="orch-input" type="number" step="0.05" min={0} max={1} value={params.strength ?? 0.7} onChange={(e) => setParams({ strength: e.target.value === '' ? undefined : parseFloat(e.target.value) })} placeholder="0.7" />
        </Field>
        <Field label="Seed">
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

        <ImageTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}
