import { useEffect, useState } from 'react';
import { Copy, X } from 'lucide-react';
import { Textarea } from '@/components/ui/input';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { parseSettingsImport } from '../../settingsHelpers';
import type { SettingsDraft } from '../../types';

/**
 * Export and import.
 *
 * **Export** writes the draft — the three fields this page owns — so the file says exactly
 * what it can carry back.
 *
 * **Import** does not write anything: it parses, sanitises and hands back a *draft*, which
 * then travels the same dirty → Save path as a typed edit. That is what makes an import
 * reversible (Discard) and keeps one write path instead of two. A blob carrying none of this
 * page's settings, or a value the server would refuse, is reported rather than half-applied.
 */
export function SettingsExportDialog({
  draft,
  onApply,
  onClose,
}: {
  draft: SettingsDraft;
  onApply: (draft: SettingsDraft) => void;
  onClose: () => void;
}) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [text, setText] = useState(() => JSON.stringify(draft, null, 2));
  const [problem, setProblem] = useState<string | null>(null);
  const [applied, setApplied] = useState<string[]>([]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const copy = () => {
    void navigator.clipboard?.writeText(text);
    pushToast('Settings JSON copied');
  };

  const apply = () => {
    const result = parseSettingsImport(text, draft);
    if (!result.ok) {
      setApplied([]);
      setProblem(result.problem);
      return;
    }
    setProblem(null);
    setApplied(result.applied);
    onApply(result.draft);
    onClose();
    pushToast(`Imported ${result.applied.join(', ')} — press Save to write it`);
  };

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-export-title"
        className="flex max-h-[88vh] w-[min(680px,94vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_30px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-4">
          <h2 id="settings-export-title" className="flex-1 text-base font-bold">
            Export / import settings
          </h2>
          <button
            type="button"
            aria-label="Close export dialog"
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-3 text-xs leading-[1.6] text-[var(--text-3)]">
            This is the part of the settings record this page owns — theme, runtime endpoints and the models directory.
            Paste a file below and press <b>Import</b>: it fills the form, and nothing is written until you save. Other
            keys in a pasted record (outputs directory, cloud rows) are ignored.
          </p>
          <Textarea
            className="h-[280px] font-mono text-xs"
            aria-label="Settings JSON"
            spellCheck={false}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
          />
          {problem && (
            <p aria-live="polite" className="mt-3 text-xs text-[var(--red)]">
              {problem}
            </p>
          )}
          {!problem && applied.length > 0 && (
            <p aria-live="polite" className="mt-3 text-xs text-[var(--green)]">
              Applied {applied.join(', ')}.
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--border-c)] px-5 py-3.5">
          <button
            type="button"
            onClick={copy}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
          >
            <Copy size={14} />
            Copy JSON
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={apply}
            className="inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
          >
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
