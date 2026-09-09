import { useState } from 'react';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';

interface SaveConfigDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-generator-settings dialog. Owns its input state; the open flag
 * lives at panel level because the header button also triggers it. (The old
 * panel had this flag but never rendered a dialog.)
 */
export function SaveConfigDialog({ open, onClose }: SaveConfigDialogProps) {
  const [configName, setConfigName] = useState('');
  const saveConfig = useVideoStore((s) => s.saveConfig);
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);

  if (!open) return null;

  const handleSave = () => {
    if (!configName.trim()) return;
    saveConfig(configName.trim(), prompt, negativePrompt || undefined, params, selectedVideoModel ?? '');
    setConfigName('');
    onClose();
  };

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Save Configuration</span>
        <input
          className="orch-input"
          placeholder="Config name..."
          value={configName}
          onChange={(e) => setConfigName(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="orch-btn primary" onClick={handleSave}>Save</button>
          <button className="orch-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
