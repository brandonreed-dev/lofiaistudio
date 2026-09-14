import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import type { PromptTemplate } from '../types.js';

const TEMPLATES_KEY = 'lofi-ai-studio-templates';

function loadTemplates(): PromptTemplate[] {
  try {
    const saved = localStorage.getItem(TEMPLATES_KEY);
    return saved ? (JSON.parse(saved) as PromptTemplate[]) : [];
  } catch {
    return [];
  }
}

interface TextTemplatesOverlayProps {
  /** Header "Templates" toggle (owned by the panel root). */
  open: boolean;
  onClose: () => void;
}

/**
 * Prompt templates panel + save dialog. Owns the (browser-local) template
 * list and the save dialog state; reads the composer input from the store.
 */
export function TextTemplatesOverlay({ open, onClose }: TextTemplatesOverlayProps) {
  const input = useChatStore((s) => s.input);
  const setInput = useChatStore((s) => s.setInput);

  const [templates, setTemplates] = useState<PromptTemplate[]>(loadTemplates);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');

  const extractVariables = (content: string): string[] => {
    const matches = content.match(/\{\{(\w+)\}\}/g) || [];
    return [...new Set(matches.map((m) => m.replace(/\{\{|\}\}/g, '')))];
  };

  const persist = (next: PromptTemplate[]) => {
    setTemplates(next);
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(next));
  };

  const saveAsTemplate = () => {
    if (!input.trim()) return;
    const template: PromptTemplate = {
      id: crypto.randomUUID(),
      name: templateName || `Template ${templates.length + 1}`,
      content: input,
      variables: extractVariables(input),
    };
    persist([...templates, template]);
    setShowSaveTemplate(false);
    setTemplateName('');
  };

  const applyTemplate = (template: PromptTemplate) => {
    setInput(template.content);
    onClose();
  };

  const deleteTemplate = (id: string) => {
    persist(templates.filter((t) => t.id !== id));
  };

  return (
    <>
      {/* Templates Panel */}
      {open && (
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
              templates.map((template) => (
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
                        {template.variables.map((v) => (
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