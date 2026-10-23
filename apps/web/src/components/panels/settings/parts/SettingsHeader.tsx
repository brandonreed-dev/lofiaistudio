import { Download, Save, Stethoscope } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';

/**
 * The panel's header: the title, and the three actions that act on the whole page.
 *
 * **Save is the only write**, and it is disabled while there is nothing to save — the mock's
 * separate per-section Save buttons are gone with the draft model, so a save is one request
 * carrying only what changed. `Ctrl/Cmd+S` reaches the same handler.
 */
export function SettingsHeader({
  dirty,
  saving,
  onSave,
  onDiagnostics,
  onExport,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onDiagnostics: () => void;
  onExport: () => void;
}) {
  const secondary =
    'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <PageHeader
      title="Settings"
      subtitle="Runtime endpoints, storage locations, appearance and cloud keys — all stored on this machine."
      actions={
        <>
          <button type="button" className={secondary} onClick={onDiagnostics}>
            <Stethoscope size={14} />
            Diagnostics
          </button>
          <button type="button" className={secondary} onClick={onExport}>
            <Download size={14} />
            Export / import
          </button>
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!dirty || saving}
            onClick={onSave}
          >
            <Save size={14} />
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    />
  );
}
