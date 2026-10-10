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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <SlidersHorizontal size={14} />
          Parameters
        </div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onClose}
        >
          <X size={12} />
          Close
        </button>
      </div>
      <div className="flex flex-col gap-3.5 p-4">
        <Field label="Templates">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
            disabled={savedConfigs.length === 0}
          >
            <option value="">{savedConfigs.length === 0 ? 'No saved templates' : 'Select a template…'}</option>
            {savedConfigs.map((config) => (
              <option key={config.id} value={config.id}>
                {config.name}
              </option>
            ))}
          </select>
        </Field>

        <ProviderSelect modality="image" value={effectiveProvider} onChange={changeProvider} />
        <ModelSelectCard />
        {isComfy && <WorkflowCard />}
        {isUnsloth && (
          <span className="text-[11px] text-[var(--text-3)]">
            Unsloth runs its own built-in diffusion graph — no workflow selection needed.
          </span>
        )}

        {isComfy && (
          <div className="flex flex-wrap gap-1">
            {PRESET_CONFIGS.map((preset) => {
              const active = params.steps === preset.params.steps && params.cfgScale === preset.params.cfgScale;
              return (
                <button
                  key={preset.id}
                  className={
                    active
                      ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2 text-xs font-semibold text-white transition-colors'
                      : 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
                  }
                  onClick={() => setParams(preset.params)}
                  title={preset.name}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
        <Field
          label="Width"
          hint={isUnsloth ? 'Multiple of 16 (256–2752 on Unsloth)' : 'Latent size (EmptyLatentImage.width)'}
        >
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={64}
            max={2048}
            step={64}
            value={params.width || 512}
            onChange={(e) => setParams({ width: parseInt(e.target.value, 10) || 512 })}
          />
        </Field>
        <Field
          label="Height"
          hint={isUnsloth ? 'Multiple of 16 (256–2752 on Unsloth)' : 'Latent size (EmptyLatentImage.height)'}
        >
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={64}
            max={2048}
            step={64}
            value={params.height || 512}
            onChange={(e) => setParams({ height: parseInt(e.target.value, 10) || 512 })}
          />
        </Field>
        <Field
          label={`Steps: ${params.steps || 20}`}
          hint={isUnsloth ? 'Unsloth denoising steps (1–100)' : 'KSampler.steps'}
        >
          <input
            type="range"
            min={1}
            max={isUnsloth ? 100 : 50}
            value={params.steps || 20}
            onChange={(e) => setParams({ steps: parseInt(e.target.value) })}
            className="w-full"
          />
        </Field>
        <Field
          label={`${isUnsloth ? 'Guidance' : 'CFG Scale'}: ${params.cfgScale ?? 7.5}`}
          hint={isUnsloth ? 'Classifier-free guidance (0–20 on Unsloth)' : 'KSampler.cfg'}
        >
          <input
            type="range"
            min={isUnsloth ? 0 : 1}
            max={20}
            step={0.5}
            value={params.cfgScale ?? 7.5}
            onChange={(e) => setParams({ cfgScale: parseFloat(e.target.value) })}
            className="w-full"
          />
        </Field>
        {isUnsloth && (
          <Field label="Batch Size" hint="Images per forward pass (Unsloth batch_size, max 32)">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={1}
              max={32}
              value={params.batchSize || 1}
              onChange={(e) => setParams({ batchSize: parseInt(e.target.value, 10) || 1 })}
            />
          </Field>
        )}
        {isComfy && (
          <>
            <Field label="Sampler">
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={params.sampler || 'euler'}
                onChange={(e) => setParams({ sampler: e.target.value })}
              >
                <option value="euler">Euler</option>
                <option value="euler_a">Euler Ancestral</option>
                <option value="dpmpp_2m">DPM++ 2M</option>
                <option value="dpmpp_2m_sde">DPM++ 2M SDE</option>
                <option value="ddim">DDIM</option>
              </select>
            </Field>
            <Field label="Scheduler" hint="KSampler.scheduler (injected into custom workflows)">
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={params.scheduler || 'normal'}
                onChange={(e) => setParams({ scheduler: e.target.value })}
              >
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
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            step="0.05"
            min={0}
            max={1}
            value={params.strength ?? 0.7}
            onChange={(e) => setParams({ strength: e.target.value === '' ? undefined : parseFloat(e.target.value) })}
            placeholder="0.7"
          />
        </Field>
        <Field label="Seed">
          <div className="flex gap-1.5">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              value={params.seed ?? ''}
              onChange={(e) => setParams({ seed: e.target.value ? parseInt(e.target.value) : undefined })}
              placeholder="Random"
            />
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => setParams({ seed: Math.floor(Math.random() * 2147483647) })}
            >
              Random
            </button>
          </div>
        </Field>

        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-1"
          onClick={() => setShowSaveTemplate(true)}
        >
          <Save size={14} />
          Save Template
        </button>

        <ImageTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
      </div>
    </div>
  );
}
