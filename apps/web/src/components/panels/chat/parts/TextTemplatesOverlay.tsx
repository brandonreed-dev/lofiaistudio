import { Plus } from 'lucide-react';
import type { TextTemplatesOverlayProps } from '../types.js';

export function TextTemplatesOverlay({
  input, templates, showTemplates, setShowTemplates, showSaveTemplate, setShowSaveTemplate,
  templateName, setTemplateName, applyTemplate, deleteTemplate, saveAsTemplate,
}: TextTemplatesOverlayProps) {
  return (
    <>
      {/* Templates Panel */}
      {showTemplates && (
        <div className="orch-card" style={{ position: 'absolute', left: 16, bottom: 180, width: 300, zIndex: 20, maxHeight: 360, overflow: 'auto' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">Prompt Templates</div>
            <button
              className="orch-btn xs"
              onClick={() => setShowSaveTemplate(true)}
              disabled={!input.trim()}
            >
              <Plus size={12} />Save
            </button>
          </div>
          <div style={{ padding: 8 }}>
            {templates.length === 0 ? (
              <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-2)', fontSize: 13 }}>
                No templates saved yet
              </div>
            ) : (
              templates.map((template: any) => (
                <div
                  key={template.id}
                  className="orch-row"
                  style={{ cursor: 'pointer' }}
                  onClick={() => applyTemplate(template)}
                >
                  <div className="orch-row-main">
                    <div className="orch-row-title" style={{ fontSize: 13 }}>{template.name}</div>
                    <div className="orch-row-sub" style={{ fontSize: 11, lineHeight: 1.3 }}>
                      {template.content.slice(0, 60)}{template.content.length > 60 ? '...' : ''}
                    </div>
                    {template.variables.length > 0 && (
                      <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                        {template.variables.map((v: string) => (
                          <span key={v} style={{ fontSize: 10, background: 'var(--bg-3)', padding: '1px 6px', borderRadius: 4 }}>
                            {'{{'}{v}{'}}'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    className="orch-icon-btn"
                    style={{ width: 22, height: 22, fontSize: 12, color: 'var(--text-3)' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteTemplate(template.id);
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Save Template Dialog */}
      {showSaveTemplate && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.5)',
        }}>
          <div className="orch-card" style={{ width: 320 }}>
            <div className="orch-card-header">
              <div className="orch-card-title">Save as Template</div>
            </div>
            <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input
                className="orch-input"
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Template name..."
              />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="orch-btn" onClick={() => setShowSaveTemplate(false)}>Cancel</button>
                <button className="orch-btn primary" onClick={saveAsTemplate}>Save</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}