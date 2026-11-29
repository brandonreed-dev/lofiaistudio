import { useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useAppDialog } from '@/components/ui/dialog';
import { useAllModels } from '@/lib/queries/models';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useSettings, useStoragePaths } from '@/lib/queries/settings';
import { useSystemResources } from '@/lib/queries/system';
import { useCloudProviders } from '@/components/panels/integrations/hooks/useIntegrationSources';
import { useSettingsStore } from '@/stores/settingsStore';
import { isMobileShell } from '@/mobile/shell';
import { SETTINGS_ROWS } from './settingsCatalog';
import { rowsForSurface, settingsKpis, visibleSettingsRowIds } from './settingsHelpers';
import { useSettingsDraft } from './hooks/useSettingsDraft';
import { useSettingsDiagnostics } from './hooks/useSettingsDiagnostics';
import { useSettingsHotkeys } from './hooks/useSettingsHotkeys';
import { SettingsDiagnosticsDialog } from './parts/dialogs/SettingsDiagnosticsDialog';
import { SettingsExportDialog } from './parts/dialogs/SettingsExportDialog';
import { SettingsHeader } from './parts/SettingsHeader';
import { SettingsKpiRow } from './parts/SettingsKpiRow';
import { SettingsSidebar } from './parts/SettingsSidebar';
import { SettingsToolbar } from './parts/SettingsToolbar';
import { AboutSection } from './parts/sections/AboutSection';
import { AppearanceSection } from './parts/sections/AppearanceSection';
import { CloudSection } from './parts/sections/CloudSection';
import { MobileSection } from './parts/sections/MobileSection';
import { RuntimeEndpointsSection } from './parts/sections/RuntimeEndpointsSection';
import { StorageLocationsSection } from './parts/sections/StorageLocationsSection';
import type { SettingsCategoryId } from './types';

/**
 * The Settings panel.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the draft, the search text and the
 * two dialogs are the only state that crosses components. The sections read the draft and their
 * own props; the figures and the diagnostics are pure derivations of reads this page already
 * makes.
 *
 * **What is stored, and what is only reported.** Five things here are settings — the theme, the
 * five runtime endpoints, and the models directory. Everything else is the server's own answer
 * (`storage-paths`, `/api/runtimes`, `/api/system/resources`) or another panel's collection (the
 * cloud rows). The mock's other sections have no field behind them and are absent rather than
 * drawn as switches that would write nothing; `docs/settings.md` lists each with its reason.
 *
 * **One write.** Save sends a patch naming only the fields this page owns and only the ones that
 * changed, because `PUT /api/settings` merges — a full-body write would clobber the outputs
 * directory and the collection-owned cloud rows.
 */
export function SettingsPanel() {
  const dialog = useAppDialog();
  const searchRef = useRef<HTMLInputElement>(null);

  const category = useSettingsStore((state) => state.category);
  const settings = useSettings();
  const storagePaths = useStoragePaths();
  const runtimes = useRuntimes();
  const resources = useSystemResources();
  const models = useAllModels();
  const cloudProviders = useCloudProviders();

  const draft = useSettingsDraft(settings.data);
  const diagnostics = useSettingsDiagnostics(draft.draft);

  const [query, setQuery] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showExport, setShowExport] = useState(false);

  const visibleRows = useMemo(
    () => visibleSettingsRowIds(query, rowsForSurface(SETTINGS_ROWS, isMobileShell())),
    [query],
  );

  const installedModels = useMemo(
    () => [...models.text, ...models.image, ...models.audio, ...models.video, ...models['3d']],
    [models],
  );

  const kpis = useMemo(
    () => settingsKpis({ runtimes: runtimes.data, resources: resources.data, models: installedModels }),
    [installedModels, resources.data, runtimes.data],
  );

  const badges = useMemo<Record<SettingsCategoryId, string | undefined>>(() => {
    const connected = runtimes.data?.filter((runtime) => runtime.connected).length ?? 0;
    const storedKeys = cloudProviders.data?.length;
    return {
      appearance: draft.draft.theme,
      runtimes: runtimes.data ? `${connected}/${runtimes.data.length}` : undefined,
      storage: draft.draft.modelsDir.trim() ? 'moved' : storagePaths.data ? 'default' : undefined,
      cloud: storedKeys === undefined ? undefined : `${storedKeys} stored`,
      mobile: undefined,
      about: 'MIT',
    };
  }, [cloudProviders.data, draft.draft.modelsDir, draft.draft.theme, runtimes.data, storagePaths.data]);

  const requestReset = useCallback(async () => {
    const confirmed = await dialog.confirm({
      title: 'Reset to defaults?',
      message:
        'The form is filled with the default theme, the default runtime endpoints and the default models directory. Nothing is written until you save, and the outputs directory is left alone — the server owns it.',
      confirmLabel: 'Reset',
      danger: true,
    });
    if (confirmed) draft.reset();
  }, [dialog, draft]);

  // Escape closes the topmost overlay this panel owns. Each dialog also handles Escape itself;
  // this is the fallback for when neither is open (where it does nothing).
  const closeTopmost = useCallback(() => {
    if (showDiagnostics) setShowDiagnostics(false);
    else if (showExport) setShowExport(false);
  }, [showDiagnostics, showExport]);

  useSettingsHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onSave: () => void draft.save(),
    onEscape: closeTopmost,
  });

  if (settings.isLoading && !settings.data) return <LoadingState />;
  if (settings.isError) {
    return (
      <ErrorState
        title="Could not load settings"
        message="The settings record did not respond."
        onRetry={() => void settings.refetch()}
      />
    );
  }

  const sections: Record<SettingsCategoryId, JSX.Element> = {
    appearance: <AppearanceSection draft={draft.draft} patch={draft.patch} visibleRows={visibleRows} />,
    runtimes: (
      <RuntimeEndpointsSection
        draft={draft.draft}
        patch={draft.patch}
        visibleRows={visibleRows}
        badge={badges.runtimes}
      />
    ),
    storage: (
      <StorageLocationsSection
        draft={draft.draft}
        patch={draft.patch}
        visibleRows={visibleRows}
        storagePaths={storagePaths.data}
        badge={badges.storage}
      />
    ),
    cloud: <CloudSection visibleRows={visibleRows} badge={badges.cloud} />,
    mobile: <MobileSection visibleRows={visibleRows} />,
    about: <AboutSection visibleRows={visibleRows} storagePaths={storagePaths.data} />,
  };

  const searching = query.trim().length > 0;

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      {dialog.dialog}

      <SettingsHeader
        dirty={draft.dirty}
        saving={draft.saving}
        onSave={() => void draft.save()}
        onDiagnostics={() => setShowDiagnostics(true)}
        onExport={() => setShowExport(true)}
      />

      <SettingsKpiRow kpis={kpis} />
      <SettingsToolbar query={query} onQuery={setQuery} onReset={() => void requestReset()} searchRef={searchRef} />

      {draft.error && (
        <p
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-[10px] border border-[rgba(239,68,68,0.25)] bg-[rgba(239,68,68,0.12)] px-3.5 py-2.5 text-[13px] text-[var(--red)]"
        >
          <AlertTriangle size={14} aria-hidden="true" />
          {draft.error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <SettingsSidebar badges={badges} />

        <div className="flex min-w-0 flex-col gap-5">
          {searching ? (
            // While searching, every section is scanned and only the matching rows render —
            // which is why the row filter is a prop rather than each section's own concern.
            visibleRows.size === 0 ? (
              <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-10 text-center">
                <div className="text-sm text-[var(--text-2)]">No settings match “{query}”.</div>
                <div className="mt-1 text-xs text-[var(--text-3)]">
                  Try a section name (appearance, runtimes, storage, cloud), a port number, or “path”.
                </div>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="mt-3 inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <>{Object.values(sections)}</>
            )
          ) : (
            sections[category]
          )}
        </div>
      </div>

      {draft.dirty && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-40 flex items-center gap-4 rounded-2xl border border-[var(--accent)] bg-[var(--bg-1)] px-5 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.25)]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} aria-hidden="true" className="text-[var(--amber)]" />
            <span className="text-[13.5px] font-semibold">Unsaved changes</span>
          </span>
          <button
            type="button"
            onClick={draft.discard}
            className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={draft.saving}
            onClick={() => void draft.save()}
            className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {draft.saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}

      {showDiagnostics && (
        <SettingsDiagnosticsDialog
          rows={diagnostics.rows}
          busy={diagnostics.busy}
          onRerun={diagnostics.rerun}
          onClose={() => setShowDiagnostics(false)}
        />
      )}

      {showExport && (
        <SettingsExportDialog draft={draft.draft} onApply={draft.applyImport} onClose={() => setShowExport(false)} />
      )}
    </div>
  );
}
