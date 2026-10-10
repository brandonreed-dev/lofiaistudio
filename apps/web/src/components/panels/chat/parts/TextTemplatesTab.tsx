import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { EmptyState } from '@/components/ui/feedback';
import { FileText, Trash2 } from 'lucide-react';
import type { TextTemplate } from '../types';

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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <FileText size={14} />
          Templates
        </div>
        <span className="text-xs text-[var(--text-2)]">
          {templates.length} template{templates.length !== 1 ? 's' : ''}
        </span>
      </div>
      <div className="p-4">
        <p className="mb-2.5 text-[11px] text-[var(--text-3)]">
          Save your current provider, model, parameters, system prompt, voice models, summary format, and memory
          settings from Parameters → Save Template.
        </p>
        {templates.length === 0 ? (
          <EmptyState
            title="No saved templates"
            subtitle="Configure the Parameters panel, then click “Save Template” to capture this setup for reuse."
          />
        ) : (
          <div className="flex flex-col">
            {templates.map((template) => (
              <div
                key={template.id}
                className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
              >
                {/*
                  The row holds two actions, so it is not itself a button — a
                  button may not contain another. The primary action (apply)
                  wraps the content and the delete control sits beside it, which
                  also removes the need for `stopPropagation`.
                */}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                  onClick={() => handleApply(template)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">{template.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      {describe(template)}
                    </div>
                    {template.description && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)] italic">
                        {template.description}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                    title="Delete this template"
                    onClick={() => deleteTemplate(template.id)}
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
