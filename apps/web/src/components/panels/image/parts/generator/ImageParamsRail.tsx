import { useId, useState } from 'react';
import { Save, SlidersHorizontal, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { PRESET_CONFIGS, useImageStore } from '@/stores/imageStore';
import { ProviderSelect, usePanelProvider } from '../../../shared/ProviderSelect';
import { ASPECT_RATIOS, clampSize, dimensionsForAspect, randomSeed, swapSize } from '../../imageParamsHelpers';
import { ImageTemplateSaveDialog } from '../templates/ImageTemplateSaveDialog';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';

interface ImageParamsRailProps {
  onClose: () => void;
}

const SUMMARY =
  'flex cursor-pointer list-none items-center gap-2 text-[13px] font-bold text-[var(--text-0)] [&::-webkit-details-marker]:hidden';
const SECTION = 'border-b border-[var(--border-c)] py-3';
const RANGE = 'w-full accent-[var(--accent)]';
const GHOST_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors';
const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';

/**
 * The generation parameters, provider-first:
 *   Model & runtime → Size → Sampling → Image-to-image → Seed → Templates.
 *
 * The visible controls follow the selected provider, so the rail only offers
 * knobs the runtime honours: ComfyUI gets sampler/scheduler and its saved
 * workflow picker, Unsloth gets the larger batch window and no workflow picker
 * (its diffusion graph is built in). The `<details>` sections are the mock's
 * collapsible groups; they need no state, so they are native elements.
 */
export function ImageParamsRail({ onClose }: ImageParamsRailProps) {
  const params = useImageStore((s) => s.params);
  const setParams = useImageStore((s) => s.setParams);
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const referenceImage = useImageStore((s) => s.referenceImage);
  const { effectiveProvider, changeProvider } = usePanelProvider('image');
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const stepsId = useId();
  const guidanceId = useId();
  const denoiseId = useId();

  const isComfy = effectiveProvider === 'comfyui';
  const isUnsloth = effectiveProvider === 'unsloth';

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const config = savedConfigs.find((candidate) => candidate.id === id);
    if (config) loadConfigIntoGenerator(config);
    setSelectedTemplateId('');
  };

  const activeRatio = ASPECT_RATIOS.find((ratio) => {
    const dimensions = dimensionsForAspect(ratio);
    return dimensions.width === params.width && dimensions.height === params.height;
  })?.id;

  return (
    <div className="flex h-fit flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <SlidersHorizontal size={14} />
          Parameters
        </div>
        <button type="button" className={GHOST_BUTTON} onClick={onClose}>
          <X size={12} />
          Close
        </button>
      </div>

      <div className="px-4 pb-4">
        <details className={SECTION} open>
          <summary className={SUMMARY}>Model &amp; runtime</summary>
          <div className="mt-3 flex flex-col gap-3">
            <Field label="Templates">
              <Select
                value={selectedTemplateId}
                onChange={(event) => handleTemplateChange(event.target.value)}
                disabled={savedConfigs.length === 0}
              >
                <option value="">{savedConfigs.length === 0 ? 'No saved templates' : 'Select a template…'}</option>
                {savedConfigs.map((config) => (
                  <option key={config.id} value={config.id}>
                    {config.name}
                  </option>
                ))}
              </Select>
            </Field>
            <ProviderSelect modality="image" value={effectiveProvider} onChange={changeProvider} />
            <ModelSelectCard />
            {isComfy && <WorkflowCard />}
            {isUnsloth && (
              <span className="text-[11px] text-[var(--text-3)]">
                Unsloth runs its own built-in diffusion graph — no workflow picker.
              </span>
            )}
          </div>
        </details>
        <details className={SECTION} open>
          <summary className={SUMMARY}>Size</summary>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex items-end gap-1.5">
              <Field label="Width">
                <Input
                  type="number"
                  min={256}
                  max={2752}
                  step={16}
                  value={params.width ?? 512}
                  onChange={(event) => setParams({ width: Number(event.target.value) || 0 })}
                  onBlur={(event) => setParams({ width: clampSize(Number(event.target.value)) })}
                />
              </Field>
              <button
                type="button"
                className={`${GHOST_BUTTON} mb-1.5`}
                title="Swap width and height"
                aria-label="Swap width and height"
                onClick={() => setParams(swapSize(params))}
              >
                ⇄
              </button>
              <Field label="Height">
                <Input
                  type="number"
                  min={256}
                  max={2752}
                  step={16}
                  value={params.height ?? 512}
                  onChange={(event) => setParams({ height: Number(event.target.value) || 0 })}
                  onBlur={(event) => setParams({ height: clampSize(Number(event.target.value)) })}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ASPECT_RATIOS.map((ratio) => (
                <button
                  key={ratio.id}
                  type="button"
                  aria-pressed={activeRatio === ratio.id}
                  className={`${CHIP} ${activeRatio === ratio.id ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
                  onClick={() => setParams(dimensionsForAspect(ratio))}
                >
                  {ratio.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[var(--text-3)]">
              Multiples of 16, 256–2752 — the window the local runtimes accept.
            </span>
          </div>
        </details>
        <details className={SECTION} open>
          <summary className={SUMMARY}>Sampling</summary>
          <div className="mt-3 flex flex-col gap-3">
            <Field label={`Steps: ${params.steps ?? 20}`} htmlFor={stepsId}>
              <input
                id={stepsId}
                type="range"
                className={RANGE}
                min={1}
                max={100}
                value={params.steps ?? 20}
                onChange={(event) => setParams({ steps: Number(event.target.value) })}
              />
            </Field>
            <Field label={`Guidance (CFG): ${(params.cfgScale ?? 7.5).toFixed(1)}`} htmlFor={guidanceId}>
              <input
                id={guidanceId}
                type="range"
                className={RANGE}
                min={0}
                max={20}
                step={0.5}
                value={params.cfgScale ?? 7.5}
                onChange={(event) => setParams({ cfgScale: Number(event.target.value) })}
              />
            </Field>
            <Field
              label="Batch size"
              hint={isUnsloth ? 'Images per pass (Unsloth batch_size, max 32)' : 'Images per pass'}
            >
              <Input
                type="number"
                min={1}
                max={isUnsloth ? 32 : 8}
                value={params.batchSize || 1}
                onChange={(event) =>
                  setParams({ batchSize: Math.max(1, Math.min(isUnsloth ? 32 : 8, Number(event.target.value) || 1)) })
                }
              />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_CONFIGS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={CHIP}
                  title={preset.name}
                  onClick={() => setParams(preset.params)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {isComfy && (
              <>
                <Field label="Sampler">
                  <Select
                    value={params.sampler || 'euler'}
                    onChange={(event) => setParams({ sampler: event.target.value })}
                  >
                    <option value="euler">Euler</option>
                    <option value="euler_a">Euler Ancestral</option>
                    <option value="dpmpp_2m">DPM++ 2M</option>
                    <option value="dpmpp_2m_sde">DPM++ 2M SDE</option>
                    <option value="ddim">DDIM</option>
                  </Select>
                </Field>
                <Field label="Scheduler" hint="KSampler.scheduler (injected into custom workflows)">
                  <Select
                    value={params.scheduler || 'normal'}
                    onChange={(event) => setParams({ scheduler: event.target.value })}
                  >
                    <option value="normal">Normal</option>
                    <option value="karras">Karras</option>
                    <option value="simple">Simple</option>
                    <option value="sgm_uniform">SGM Uniform</option>
                  </Select>
                </Field>
              </>
            )}
          </div>
        </details>
        <details className={SECTION} open>
          <summary className={SUMMARY}>Image-to-image</summary>
          <div className="mt-3">
            <Field
              label={`Denoise strength: ${(params.strength ?? 0.7).toFixed(2)}`}
              hint={referenceImage ? 'Lower keeps more of the reference.' : 'Add a reference image to enable.'}
              htmlFor={denoiseId}
            >
              <input
                id={denoiseId}
                type="range"
                className={RANGE}
                min={0}
                max={1}
                step={0.05}
                value={params.strength ?? 0.7}
                disabled={!referenceImage}
                onChange={(event) => setParams({ strength: Number(event.target.value) })}
              />
            </Field>
          </div>
        </details>

        <details className={SECTION} open>
          <summary className={SUMMARY}>Seed</summary>
          <div className="mt-3 flex items-end gap-1.5">
            <Field label="Seed" hint="Blank = random each time">
              <Input
                type="number"
                value={params.seed ?? ''}
                placeholder="Random"
                onChange={(event) =>
                  setParams({ seed: event.target.value === '' ? undefined : Number(event.target.value) })
                }
              />
            </Field>
            <button
              type="button"
              className={`${GHOST_BUTTON} mb-1.5`}
              title="Roll a random seed"
              aria-label="Roll a random seed"
              onClick={() => setParams({ seed: randomSeed() })}
            >
              🎲
            </button>
          </div>
        </details>

        <div className="pt-3">
          <button
            type="button"
            className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => setShowSaveTemplate(true)}
          >
            <Save size={14} />
            Save as template
          </button>
          <ImageTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
        </div>
      </div>
    </div>
  );
}
