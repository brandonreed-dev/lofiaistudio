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
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">Templates</div>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          {savedConfigs.length} template{savedConfigs.length !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="orch-card-body">
        <p style={{ fontSize: 11, color: 'var(--text-3)', margin: '0 0 10px' }}>
          Save a template from Parameters → Save Template, then load or delete it here.
        </p>
        {savedConfigs.length === 0 ? (
          <EmptyState
            title="No saved templates"
            subtitle="Configure Parameters, then click “Save Template” to capture this setup for reuse."
          />
        ) : (
          <div className="orch-list">
            {savedConfigs.map((config) => (
              <div key={config.id} className="orch-row" onClick={() => handleLoad(config)}>
                <div className="orch-row-main">
                  <div className="orch-row-title">{config.name}</div>
                  <div className="orch-row-sub">{describe(config)}</div>
                  {config.description && (
                    <div className="orch-row-sub" style={{ fontStyle: 'italic' }}>{config.description}</div>
                  )}
                </div>
                <div className="orch-row-actions">
                  <button
                    className="orch-btn xs ghost"
                    title="Delete this template"
                    onClick={(e) => { e.stopPropagation(); deleteConfig(config.id); }}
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
