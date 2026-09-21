import { useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

interface VideoConfigsTabProps {
  /** Panel root: jump back to the generator after loading a config. */
  onLoadConfig: () => void;
}

/**
 * Saved-config browser for the video panel. Saving and re-loading a config is
 * the only way to reuse a prompt/parameter/model/mode combination, so the tab
 * replaces the old "Workflow integrations coming soon." placeholder —
 * ComfyUI workflows themselves are selected in the generator's WorkflowCard.
 */
export function VideoConfigsTab({ onLoadConfig }: VideoConfigsTabProps) {
  const [configName, setConfigName] = useState('');
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const saveConfig = useVideoStore((s) => s.saveConfig);
  const deleteConfig = useVideoStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useVideoStore((s) => s.loadConfigIntoGenerator);
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const mode = useVideoStore((s) => s.mode);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleSave = () => {
    const name = configName.trim() || `Config ${savedConfigs.length + 1}`;
    saveConfig(name, prompt, negativePrompt || undefined, params, selectedVideoModel ?? '', mode);
    setConfigName('');
    pushToast(`Saved config "${name}"`);
  };

  const handleLoad = (config: (typeof savedConfigs)[number]) => {
    loadConfigIntoGenerator(config);
    if (config.mode) useVideoStore.getState().setMode(config.mode);
    if (config.params.workflowId) useVideoStore.getState().setSelectedWorkflowId(config.params.workflowId);
    if (config.modelId) useModelStore.getState().setSelectedModel('video', config.modelId);
    onLoadConfig();
    pushToast(`Loaded config "${config.name}" into generator`);
  };

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">Saved Configs</div>
      </div>
      <div className="orch-card-body">
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            className="orch-input"
            value={configName}
            onChange={(e) => setConfigName(e.target.value)}
            placeholder="Config name"
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
          />
          <button className="orch-btn primary" onClick={handleSave} disabled={!prompt.trim()}>
            <Save size={14} />Save current
          </button>
        </div>
        <p style={{ fontSize: 11, color: 'var(--text-3)', margin: '0 0 10px' }}>
          Saves the prompt, parameters, model, mode, and selected ComfyUI workflow.
        </p>
        {savedConfigs.length === 0 ? (
          <EmptyState title="No saved configs" subtitle="Save the current prompt and parameters for reuse." />
        ) : (
          <div className="orch-list">
            {savedConfigs.map((config) => (
              <div key={config.id} className="orch-row" onClick={() => handleLoad(config)}>
                <div className="orch-row-main">
                  <div className="orch-row-title">
                    {config.name}
                    <span className="orch-chip blue">{config.mode ?? 'text-to-video'}</span>
                  </div>
                  <div className="orch-row-sub">{config.prompt || 'No prompt stored'}</div>
                </div>
                <div className="orch-row-actions">
                  <button
                    className="orch-btn xs ghost"
                    title="Delete this config"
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
