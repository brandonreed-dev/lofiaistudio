import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { EmptyState } from '@/components/ui/feedback';
import { FileText, Trash2 } from 'lucide-react';
import type { TextTemplate } from '../types.js';

interface TextTemplatesTabProps {
  /** Panel root: jump back to the chat after loading a template. */
  onOpenChat: () => void;
}

/** Compact one-line summary of a template's key settings. */
function describe(template: TextTemplate): string {
  const parts: string[] = [];
  if (template.provider) parts.push(template.provider);
  if (template.model) parts.push(template.model);
  if (template.parameters.temperature !== undefined) {
    parts.push(`temp ${template.parameters.temperature}`);
  }
  if (template.memory.enabled) parts.push(`memory:${template.memory.mode}`);
  return parts.join(' · ') || 'Default settings';
}

/**
 * Saved-template browser for the chat panel. Templates are full parameter
 * snapshots (provider, model, sampling params, system prompt, voice models,
 * summary format, and memory) — click one to load it and return to chat.
 */
export function TextTemplatesTab({ onOpenChat }: TextTemplatesTabProps) {
  const templates = useChatStore((s) => s.templates);
  const applyTemplate = useChatStore((s) => s.applyTemplate);
  const deleteTemplate = useChatStore((s) => s.deleteTemplate);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleApply = (template: TextTemplate) => {
    applyTemplate(template);
    pushToast(`Applied template "${template.name}"`);
    onOpenChat();
  };

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title"><FileText size={14} />Templates</div>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          {templates.length} template{templates.length !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="orch-card-body">
        <p style={{ fontSize: 11, color: 'var(--text-3)', margin: '0 0 10px' }}>
          Save your current provider, model, parameters, system prompt, voice models, summary format, and memory settings from Parameters → Save Template.
        </p>
        {templates.length === 0 ? (
          <EmptyState
            title="No saved templates"
            subtitle="Configure the Parameters panel, then click “Save Template” to capture this setup for reuse."
          />
        ) : (
          <div className="orch-list">
            {templates.map((template) => (
              <div key={template.id} className="orch-row" onClick={() => handleApply(template)}>
                <div className="orch-row-main">
                  <div className="orch-row-title">{template.name}</div>
                  <div className="orch-row-sub">{describe(template)}</div>
                  {template.description && (
                    <div className="orch-row-sub" style={{ fontStyle: 'italic' }}>{template.description}</div>
                  )}
                </div>
                <div className="orch-row-actions">
                  <button
                    className="orch-btn xs ghost"
                    title="Delete this template"
                    onClick={(e) => { e.stopPropagation(); deleteTemplate(template.id); }}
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
