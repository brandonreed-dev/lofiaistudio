import { useState } from 'react';
import { useChatStore } from '@/stores/chatStore';

interface TextTemplateSaveDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-parameters dialog. Captures the active provider, model, sampling
 * params, system prompt, voice models, summary format, and memory settings into
 * a named template (with an optional description) via `chatStore.saveTemplate`.
 */
export function TextTemplateSaveDialog({ open, onClose }: TextTemplateSaveDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const saveTemplate = useChatStore((s) => s.saveTemplate);

  if (!open) return null;

  const handleSave = () => {
    if (!name.trim()) return;
    saveTemplate(name.trim(), description);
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
