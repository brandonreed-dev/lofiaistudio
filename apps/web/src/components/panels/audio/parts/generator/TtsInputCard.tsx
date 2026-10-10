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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--text-2)]">Text to Synthesize</span>
          <div className="flex gap-1">
            {promptTemplates.length > 0 && (
              <div className="relative">
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => setShowTemplateMenu(!showTemplateMenu)}
                >
                  <FolderOpen size={12} />
                  Templates
                </button>
                {showTemplateMenu && (
                  <div className="absolute right-0 top-full z-10 min-w-[200px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[0_4px_12px_rgba(0,0,0,0.2)]">
                    {promptTemplates.map((t) => (
                      <div
                        key={t.id}
                        className="flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-[13px]"
                        onClick={() => {
                          setText(t.text);
                          setShowTemplateMenu(false);
                        }}
                      >
                        <span className="flex-1">{t.name}</span>
                        <button
                          className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)]"
                          onClick={(e) => {
                            e.stopPropagation();
                            deletePromptTemplate(t.id);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => setShowSaveTemplate(true)}
              title="Save as template"
            >
              <FileText size={12} />
              Save
            </button>
          </div>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Enter text to convert to speech..."
          className="min-h-[60px] w-full resize-none rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-[13.5px] leading-[1.5] text-[var(--text-1)] outline-none"
          rows={4}
          disabled={isProcessing}
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--text-2)]">
            {text.length} characters · Model: {activeTtsModel?.name || 'None'}
          </span>
        </div>
        {showSaveTemplate && (
          <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-c)] p-2.5">
            <span className="text-xs font-semibold">Save as Template</span>
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              placeholder="Template name..."
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
            />
            <div className="flex gap-1.5">
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={handleSaveTemplate}
              >
                Save
              </button>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => setShowSaveTemplate(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
