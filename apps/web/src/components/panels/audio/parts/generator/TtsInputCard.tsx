import { useEffect, useState } from 'react';
import { FolderOpen, FileText, Trash2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioModelLists } from '../../hooks/useAudioModels';

/**
 * TTS text input with prompt-template menu. The template menu state is local —
 * nothing outside this card needs it (Escape closes the topmost of its overlays).
 */
export function TtsInputCard() {
  const text = useAudioStore((s) => s.text);
  const setText = useAudioStore((s) => s.setText);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const promptTemplates = useAudioStore((s) => s.promptTemplates);
  const addPromptTemplate = useAudioStore((s) => s.addPromptTemplate);
  const deletePromptTemplate = useAudioStore((s) => s.deletePromptTemplate);
  const { activeTtsModel } = useAudioModelLists();

  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');

  useEffect(() => {
    if (!showTemplateMenu && !showSaveTemplate) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSaveTemplate) setShowSaveTemplate(false);
        else if (showTemplateMenu) setShowTemplateMenu(false);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [showTemplateMenu, showSaveTemplate]);

  const handleSaveTemplate = () => {
    if (templateName.trim() && text) {
      addPromptTemplate(templateName.trim(), text);
      setTemplateName('');
      setShowSaveTemplate(false);
    }
  };

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Text to Synthesize</span>
          <div style={{ display: 'flex', gap: 4 }}>
            {promptTemplates.length > 0 && (
              <div style={{ position: 'relative' }}>
                <button className="orch-btn xs ghost" onClick={() => setShowTemplateMenu(!showTemplateMenu)}>
                  <FolderOpen size={12} />Templates
                </button>
                {showTemplateMenu && (
                  <div style={{
                    position: 'absolute', top: '100%', right: 0, zIndex: 10, minWidth: 200,
                    background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8,
                    boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4,
                  }}>
                    {promptTemplates.map((t) => (
                      <div
                        key={t.id}
                        className="orch-row"
                        style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }}
                        onClick={() => { setText(t.text); setShowTemplateMenu(false); }}
                      >
                        <span style={{ flex: 1 }}>{t.name}</span>
                        <button
                          className="orch-icon-btn"
                          style={{ color: 'var(--text-3)', width: 20, height: 20 }}
                          onClick={(e) => { e.stopPropagation(); deletePromptTemplate(t.id); }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button className="orch-btn xs ghost" onClick={() => setShowSaveTemplate(true)} title="Save as template">
              <FileText size={12} />Save
            </button>
          </div>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Enter text to convert to speech..."
          style={{
            width: '100%', resize: 'none', borderRadius: 8,
            border: '1px solid var(--border-c)', background: 'var(--bg-2)',
            padding: '8px 12px', fontSize: 13.5, color: 'var(--text-1)',
            outline: 'none', minHeight: 60, lineHeight: 1.5,
          }}
          rows={4}
          disabled={isProcessing}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
            {text.length} characters · Model: {activeTtsModel?.name || 'None'}
          </span>
        </div>
        {showSaveTemplate && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--border-c)', borderRadius: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Save as Template</span>
            <input
              className="orch-input"
              placeholder="Template name..."
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="orch-btn primary" onClick={handleSaveTemplate}>Save</button>
              <button className="orch-btn" onClick={() => setShowSaveTemplate(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
