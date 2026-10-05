import { useState } from 'react';
import { useVideoStore, videoModeFor } from '@/stores/videoStore';
import { useModelStore } from '@/stores';

interface VideoTemplateSaveDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-parameters dialog. Captures the active prompt, negative prompt,
 * parameters, model, and flow (derived from the reference image) into a named
 * template (with an optional description) via `videoStore.saveConfig`. The
 * reference image itself is intentionally not persisted.
 */
export function VideoTemplateSaveDialog({ open, onClose }: VideoTemplateSaveDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const saveConfig = useVideoStore((s) => s.saveConfig);
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const referenceImage = useVideoStore((s) => s.referenceImage);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);

  if (!open) return null;

  const handleSave = () => {
    if (!name.trim()) return;
    saveConfig(
      name.trim(),
      prompt,
      negativePrompt || undefined,
      params,
      selectedVideoModel ?? '',
      videoModeFor(referenceImage),
      description.trim() || undefined,
    );
    setName('');
    setDescription('');
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 50, display: 'flex',
      alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)',
    }}>
      <div className="orch-card" style={{ width: 360 }}>
        <div className="orch-card-header">
          <div className="orch-card-title">Save Template</div>
        </div>
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            className="orch-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Template name..."
            autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
          />
          <textarea
            className="orch-textarea"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description..."
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="orch-btn" onClick={onClose}>Cancel</button>
            <button className="orch-btn primary" onClick={handleSave} disabled={!name.trim()}>Save</button>
          </div>
        </div>
      </div>
    </div>
  );
}
