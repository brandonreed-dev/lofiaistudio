import { Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useAudioStore, type SavedAudioConfig } from '@/stores/audioStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { describeAudioTemplate } from './templateSummary';

interface AudioTemplatesTabProps {
  /** Panel root: jump back to the generator after loading a template. */
  onLoadConfig: () => void;
}

/**
 * Saved-template browser for the audio panel. Saving happens in the Parameters
 * panel ("Save Template"); this tab lists, loads, and deletes templates.
 */
export function AudioTemplatesTab({ onLoadConfig }: AudioTemplatesTabProps) {
  const savedConfigs = useAudioStore((s) => s.savedConfigs);
  const deleteConfig = useAudioStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useAudioStore((s) => s.loadConfigIntoGenerator);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleLoad = (config: SavedAudioConfig) => {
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
                  <div className="orch-row-sub">{describeAudioTemplate(config)}</div>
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
