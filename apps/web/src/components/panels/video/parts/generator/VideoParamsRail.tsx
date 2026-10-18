import { useId, useState } from 'react';
import { Save, SlidersHorizontal, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useVideoStore } from '@/stores/videoStore';
import { ProviderSelect, usePanelProvider } from '../../../shared/ProviderSelect';
import { clampVideoSize, describeClip, randomSeed, swapSize } from '../../videoParamsHelpers';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';

interface VideoParamsRailProps {
  onClose: () => void;
  /** Opens the panel's one Save-template dialog (owned by the root, so Ctrl+S reaches it). */
  onSaveTemplate: () => void;
}

const SUMMARY =
  'flex cursor-pointer list-none items-center gap-2 text-[13px] font-bold text-[var(--text-0)] [&::-webkit-details-marker]:hidden';
const SECTION = 'border-b border-[var(--border-c)] py-3';
const RANGE = 'w-full accent-[var(--accent)]';
const GHOST_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors';

/**
 * The generation parameters, provider-first:
 *   Model & runtime → Frame → Sampling → Seed → Templates.
 *
 * The visible controls follow the selected provider, so the rail only offers
 * knobs the runtime honours: ComfyUI gets sampler/scheduler and its saved
 * workflow picker, Unsloth gets the larger step window and no workflow picker
 * (its diffusion graph is built in). The `<details>` sections are the mock's
 * collapsible groups; they need no state, so they are native elements.
 *
 * The duration box is arithmetic, not a stored field: `frames / fps` is exactly
 * how the runtime derives the clip's length, so it is the honest readout.
 */
export function VideoParamsRail({ onClose, onSaveTemplate }: VideoParamsRailProps) {
  const params = useVideoStore((s) => s.params);
  const setParams = useVideoStore((s) => s.setParams);
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useVideoStore((s) => s.loadConfigIntoGenerator);
  const { effectiveProvider, changeProvider } = usePanelProvider('video');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const framesId = useId();
  const fpsId = useId();
  const stepsId = useId();
  const guidanceId = useId();

  const isComfy = effectiveProvider === 'comfyui';
  const isUnsloth = effectiveProvider === 'unsloth';
  const frames = params.frames ?? 16;
  const fps = params.fps ?? 20;

  const handleTemplateChange = (id: string) => {
    if (!id) return;
    const config = savedConfigs.find((candidate) => candidate.id === id);
    if (config) loadConfigIntoGenerator(config);
    setSelectedTemplateId('');
  };

  return (
    <div className="flex h-fit flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <SlidersHorizontal size={14} />
          Parameters
        </div>
        <button
          type="button"
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onClose}
          aria-label="Close parameters"
        >
          <X size={12} />
          Close
        </button>
      </div>

      <div className="flex flex-col px-4 pb-4">
        <details className={SECTION} open>
          <summary className={SUMMARY}>Model &amp; runtime</summary>
          <div className="mt-3 flex flex-col gap-3">
            <ProviderSelect modality="video" value={effectiveProvider} onChange={changeProvider} />
            <ModelSelectCard />
            {isComfy && <WorkflowCard />}
            {isUnsloth && (
              <span className="text-[11px] text-[var(--text-3)]">
                Unsloth runs its own built-in video graph — no workflow selection needed.
              </span>
            )}
          </div>
        </details>

        <details className={SECTION} open>
          <summary className={SUMMARY}>Frame</summary>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex items-end gap-1.5">
              <Field label="Width">
                <Input
                  type="number"
                  step={16}
                  value={params.width ?? 768}
                  onChange={(event) => setParams({ width: clampVideoSize(Number(event.target.value)) })}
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
                  step={16}
                  value={params.height ?? 512}
                  onChange={(event) => setParams({ height: clampVideoSize(Number(event.target.value)) })}
                />
              </Field>
            </div>
            <span className="text-[11px] text-[var(--text-3)]">Multiples of 16 · 256–1920 on Unsloth</span>

            <Field label={`Frames: ${frames}`} htmlFor={framesId} hint="How many frames to render">
              <input
                id={framesId}
                type="range"
                className={RANGE}
                min={8}
                max={121}
                value={frames}
                onChange={(event) => setParams({ frames: Number(event.target.value) })}
              />
            </Field>
            <Field label={`FPS: ${fps}`} htmlFor={fpsId} hint="Playback rate the frames are encoded at">
              <input
                id={fpsId}
                type="range"
                className={RANGE}
                min={4}
                max={60}
                value={fps}
                onChange={(event) => setParams({ fps: Number(event.target.value) })}
              />
            </Field>
            <div className="rounded-[10px] bg-[var(--accent)]/12 px-3 py-2 text-center text-[13px] font-bold text-[var(--accent)]">
              {describeClip(frames, fps)}
            </div>
          </div>
        </details>

        <details className={SECTION} open>
          <summary className={SUMMARY}>Sampling</summary>
          <div className="mt-3 flex flex-col gap-3">
            <Field
              label={`Steps: ${params.steps ?? 15}`}
              htmlFor={stepsId}
              hint={isUnsloth ? 'Unsloth denoising steps (1–100)' : 'KSampler.steps'}
            >
              <input
                id={stepsId}
                type="range"
                className={RANGE}
                min={1}
                max={isUnsloth ? 100 : 50}
                value={params.steps ?? 15}
                onChange={(event) => setParams({ steps: Number(event.target.value) })}
              />
            </Field>
            <Field
              label={`${isUnsloth ? 'Guidance' : 'CFG Scale'}: ${params.cfgScale ?? 5}`}
              htmlFor={guidanceId}
              hint={isUnsloth ? 'Classifier-free guidance (0–20 on Unsloth)' : 'KSampler.cfg'}
            >
              <input
                id={guidanceId}
                type="range"
                className={RANGE}
                min={isUnsloth ? 0 : 1}
                max={20}
                step={0.5}
                value={params.cfgScale ?? 5}
                onChange={(event) => setParams({ cfgScale: Number(event.target.value) })}
              />
            </Field>
            {isComfy && (
              <>
                <Field label="Sampler" hint="KSampler.sampler_name">
                  <Select
                    value={params.sampler || 'uni_pc'}
                    onChange={(event) => setParams({ sampler: event.target.value })}
                  >
                    <option value="uni_pc">UniPC</option>
                    <option value="uni_pc_bh2">UniPC BH2</option>
                    <option value="euler">Euler</option>
                    <option value="euler_a">Euler Ancestral</option>
                    <option value="dpmpp_2m">DPM++ 2M</option>
                    <option value="dpmpp_2m_sde">DPM++ 2M SDE</option>
                    <option value="ddim">DDIM</option>
                  </Select>
                </Field>
                <Field label="Scheduler" hint="KSampler.scheduler">
                  <Select
                    value={params.scheduler || 'simple'}
                    onChange={(event) => setParams({ scheduler: event.target.value })}
                  >
                    <option value="simple">Simple</option>
                    <option value="normal">Normal</option>
                    <option value="karras">Karras</option>
                    <option value="sgm_uniform">SGM Uniform</option>
                  </Select>
                </Field>
              </>
            )}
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
          <Field label="Template">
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
          <button
            type="button"
            className="mt-3 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onSaveTemplate}
          >
            <Save size={14} />
            Save as template
          </button>
        </div>
      </div>
    </div>
  );
}
