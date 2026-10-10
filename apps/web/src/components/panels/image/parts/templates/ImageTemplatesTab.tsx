import { Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useImageStore, type SavedImageConfig } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

interface ImageTemplatesTabProps {
  /** Panel root: jump back to the generator after loading a template. */
  onLoadConfig: () => void;
}

/** Compact one-line summary of a saved config's key settings. */
function describe(config: SavedImageConfig): string {
  const parts: string[] = [];
  if (config.params.width && config.params.height) {
    parts.push(`${config.params.width}×${config.params.height}`);
  }
  if (config.params.steps) parts.push(`${config.params.steps} steps`);
  if (config.params.cfgScale) parts.push(`CFG ${config.params.cfgScale}`);
  return parts.join(' · ') || 'Default settings';
}

/**
 * Saved-template browser for the image generator. Saving happens in the
 * Parameters panel ("Save Template"); this tab lists, loads, and deletes
 * templates.
 */
export function ImageTemplatesTab({ onLoadConfig }: ImageTemplatesTabProps) {
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const deleteConfig = useImageStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleLoad = (config: SavedImageConfig) => {
    loadConfigIntoGenerator(config);
    pushToast(`Loaded template "${config.name}" into generator`);
    onLoadConfig();
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Templates</div>
        <span className="text-xs text-[var(--text-2)]">
          {savedConfigs.length} template{savedConfigs.length !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="p-4">
        <p className="mb-2.5 text-[11px] text-[var(--text-3)]">
          Save a template from Parameters → Save Template, then load or delete it here.
        </p>
        {savedConfigs.length === 0 ? (
          <EmptyState
            title="No saved templates"
            subtitle="Configure Parameters, then click “Save Template” to capture this setup for reuse."
          />
        ) : (
          <div className="flex flex-col">
            {savedConfigs.map((config) => (
              <div
                key={config.id}
                className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
              >
                {/* Row holds both "load" and "delete", so the primary action wraps the content. */}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                  onClick={() => handleLoad(config)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">{config.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      {describe(config)}
                    </div>
                    {config.description && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)] italic">
                        {config.description}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                    title="Delete this template"
                    onClick={() => deleteConfig(config.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
