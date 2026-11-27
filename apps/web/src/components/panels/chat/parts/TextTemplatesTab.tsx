import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { EmptyState } from '@/components/ui/feedback';
import type { TextTemplate } from '../types';
import { TextTemplateSaveDialog } from './TextTemplateSaveDialog';
import { TextTemplateEditDialog } from './TextTemplateEditDialog';

interface TextTemplatesTabProps {
  /** Panel root: jump back to the chat after loading a template. */
  onOpenChat: () => void;
}

/** Compact one-line summary of a template's key settings. */
function describe(template: TextTemplate): string {
  const parts: string[] = [];
  if (template.provider) parts.push(template.provider);
  if (template.model) parts.push(template.model);
  if (template.parameters.temperature !== undefined) parts.push(`temp ${template.parameters.temperature}`);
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
  const [showSave, setShowSave] = useState(false);
  const [editing, setEditing] = useState<TextTemplate | null>(null);

  const handleApply = (template: TextTemplate) => {
    applyTemplate(template);
    pushToast(`Applied template "${template.name}"`);
    onOpenChat();
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px]">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto text-[22px] font-bold tracking-[-0.015em]">Prompts</h2>
          <button
            type="button"
            onClick={() => setShowSave(true)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Plus size={14} />
            New prompt
          </button>
        </div>
        <p className="mb-4 mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Reusable prompts and full setups — provider, model, parameters, system prompt, voice, summary format and
          memory. Edit a prompt here or use AI Assist to rewrite it.
        </p>

        {templates.length === 0 ? (
          <EmptyState
            title="No saved prompts"
            subtitle="Configure the Parameters drawer, then click “New prompt” to capture this setup for reuse."
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
            {templates.map((template) => (
              <div
                key={template.id}
                className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5"
                data-testid="template-card"
              >
                <b className="text-[13.5px] font-semibold">{template.name}</b>
                <div className="mb-3 mt-1 truncate text-xs text-[var(--text-3)]">{describe(template)}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleApply(template)}
                    className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
                  >
                    Use
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(template)}
                    aria-label={`Edit ${template.name}`}
                    title="Edit this prompt"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTemplate(template.id)}
                    aria-label={`Delete ${template.name}`}
                    title="Delete this template"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <TextTemplateSaveDialog open={showSave} onClose={() => setShowSave(false)} />
      {editing && <TextTemplateEditDialog key={editing.id} template={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
