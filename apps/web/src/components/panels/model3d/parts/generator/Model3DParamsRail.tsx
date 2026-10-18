import { useId, useState } from 'react';
import { Save, SlidersHorizontal, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/input';
import { MODEL3D_PRESET_CONFIGS, useModel3DStore } from '@/stores/model3dStore';
import { ProviderSelect, usePanelProvider } from '../../../shared/ProviderSelect';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';
import { MeshSection, OutputSection, SECTION, SeedSection, SUMMARY } from './Model3DRailSections';

interface Model3DParamsRailProps {
  onClose: () => void;
  /** Opens the panel's one Save-template dialog (owned by the root, so Ctrl+S reaches it). */
  onSaveTemplate: () => void;
}

const RANGE = 'w-full accent-[var(--accent)]';
const CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
const CHIP_ON = 'border-[var(--accent)] bg-[var(--accent)]/12 font-semibold text-[var(--accent)]';

/**
 * The generation parameters, in the order the sibling panels use:
 *   Templates → Provider → Model & workflow → Quality → Output → Mesh → Seed.
 *
 * The visible controls follow the selected provider: ComfyUI gets its saved
 * workflow picker, and the mesh knobs live behind their own collapsible section
 * because only Hunyuan3D's graph reads them. The `<details>` groups are the mock's
 * collapsible sections and need no state, so they are native elements.
 */
export function Model3DParamsRail({ onClose, onSaveTemplate }: Model3DParamsRailProps) {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);
  const savedConfigs = useModel3DStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useModel3DStore((s) => s.loadConfigIntoGenerator);
  const { effectiveProvider, changeProvider } = usePanelProvider('3d');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const stepsId = useId();
  const cfgId = useId();

  const isComfy = effectiveProvider === 'comfyui';
  const activePreset = MODEL3D_PRESET_CONFIGS.find(
    (preset) =>
      params.steps === preset.params.steps &&
      params.cfgScale === preset.params.cfgScale &&
      params.textureResolution === preset.params.textureResolution,
  )?.id;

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
        <div className="pt-3">
          <Field label="Templates" hint="Saved in the Templates tab.">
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
        </div>

        <details className={SECTION} open>
          <summary className={SUMMARY}>Model &amp; workflow</summary>
          <div className="mt-3 flex flex-col gap-3.5">
            <ProviderSelect modality="3d" value={effectiveProvider} onChange={changeProvider} />
            <ModelSelectCard />
            {isComfy && <WorkflowCard />}
          </div>
        </details>

        <QualitySection
          activePreset={activePreset}
          onPreset={(preset) => setParams(preset)}
          stepsId={stepsId}
          cfgId={cfgId}
        />

        <OutputSection />
        <MeshSection />
        <SeedSection />

        <div className="pt-3">
          <button
            type="button"
            className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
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

/** The mock's Quality/Fast/Balanced chips plus the steps and CFG sliders. */
function QualitySection({
  activePreset,
  onPreset,
  stepsId,
  cfgId,
}: {
  activePreset: string | undefined;
  onPreset: (params: (typeof MODEL3D_PRESET_CONFIGS)[number]['params']) => void;
  stepsId: string;
  cfgId: string;
}) {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);

  return (
    <details className={SECTION} open>
      <summary className={SUMMARY}>Quality</summary>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {MODEL3D_PRESET_CONFIGS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={activePreset === preset.id}
            className={`${CHIP} ${activePreset === preset.id ? CHIP_ON : ''}`}
            title={preset.name}
            onClick={() => onPreset(preset.params)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-3.5">
        <Field label={`Steps: ${params.steps ?? 25}`} htmlFor={stepsId}>
          <input
            id={stepsId}
            type="range"
            className={RANGE}
            min={1}
            max={100}
            value={params.steps ?? 25}
            onChange={(event) => setParams({ steps: Number(event.target.value) })}
          />
        </Field>
        <Field label={`CFG scale: ${(params.cfgScale ?? 7.5).toFixed(1)}`} htmlFor={cfgId}>
          <input
            id={cfgId}
            type="range"
            className={RANGE}
            min={0}
            max={20}
            step={0.5}
            value={params.cfgScale ?? 7.5}
            onChange={(event) => setParams({ cfgScale: Number(event.target.value) })}
          />
        </Field>
      </div>
    </details>
  );
}
