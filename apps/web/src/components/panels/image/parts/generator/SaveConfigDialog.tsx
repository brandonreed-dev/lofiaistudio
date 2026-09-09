import { useState } from 'react';
import { useImageStore } from '@/stores/imageStore';

interface SaveConfigDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-generator-settings dialog. Owns its input state; the open flag
 * lives at panel level because the header button also triggers it.
 */
export function SaveConfigDialog({ open, onClose }: SaveConfigDialogProps) {
  const [configName, setConfigName] = useState('');
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const saveConfig = useImageStore((s) => s.saveConfig);
  const prompt = useImageStore((s) => s.prompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const mode = useImageStore((s) => s.mode);
  const params = useImageStore((s) => s.params);

  if (!open) return null;

  const handleSave = () => {
    if (!configName.trim()) return;
    saveConfig(configName || `Config ${savedConfigs.length + 1}`, prompt, negativePrompt, mode, params);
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
