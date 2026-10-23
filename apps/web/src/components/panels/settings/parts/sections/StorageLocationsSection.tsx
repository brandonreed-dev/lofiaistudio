import type { StoragePathsInfo } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { STORAGE_ROWS } from '../../settingsCatalog';
import { SettingsNoteRow, SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import type { SettingsSectionProps, StorageRowSource } from '../../types';

/**
 * Storage locations.
 *
 * Two kinds of fact live here, and the section is careful to keep them apart:
 *
 * - **Reported** roots (`dataDir`, `databaseDir`, `outputsDir`, `storePath`) — read-only,
 *   because they come from the server's environment. The store cannot describe the directory
 *   it lives in, which is exactly why they are not settings.
 * - **Stored** `modelsDir` — the one path this page owns. Downloads follow a new value
 *   immediately; the built-in engines read it when they start, which the row says.
 */
export function StorageLocationsSection({
  draft,
  patch,
  visibleRows,
  storagePaths,
  badge,
}: SettingsSectionProps & { storagePaths?: StoragePathsInfo | undefined; badge?: string | undefined }) {
  const resolved: Record<Exclude<StorageRowSource, 'modelsDir' | 'envVars'>, string> = {
    dataDir: storagePaths?.dataDir ?? '',
    databaseDir: storagePaths?.databaseDir ?? '',
    outputsDir: storagePaths?.outputsDir ?? '',
    storePath: storagePaths?.storePath ?? '',
  };

  return (
    <SettingsSectionCard id="storage" title="Storage locations" badge={badge} badgeTone="muted">
      {!storagePaths && (
        <p className="border-b border-[var(--border-c)] pb-3.5 text-xs text-[var(--amber)]">
          The resolved paths could not be read, so the reported locations are blank. The models directory below is still
          editable.
        </p>
      )}

      {STORAGE_ROWS.map((row) => {
        const visible = visibleRows.has(row.id);

        if (row.kind === 'note') {
          return (
            <SettingsNoteRow key={row.id} id={row.id} label={row.label} visible={visible}>
              {row.description}
              {storagePaths && (
                <>
                  {' '}
                  <code className="rounded-[3px] bg-[var(--bg-3)] px-1">{storagePaths.envVars.data}</code>,{' '}
                  <code className="rounded-[3px] bg-[var(--bg-3)] px-1">{storagePaths.envVars.database}</code> and{' '}
                  <code className="rounded-[3px] bg-[var(--bg-3)] px-1">{storagePaths.envVars.master}</code> pin them.{' '}
                  {storagePaths.overridden
                    ? 'A location override is currently active.'
                    : 'No override is active, so the defaults below are in use.'}
                </>
              )}
            </SettingsNoteRow>
          );
        }

        if (row.kind === 'editable') {
          return (
            <SettingsRow key={row.id} id={row.id} label={row.label} description={row.description} visible={visible}>
              <Input
                className="w-[300px] max-w-full"
                value={draft.modelsDir}
                placeholder={storagePaths?.defaultModelsDir ?? 'the default models directory'}
                aria-label="Models directory"
                onChange={(event) => patch({ modelsDir: event.target.value })}
              />
            </SettingsRow>
          );
        }

        return (
          <SettingsRow key={row.id} id={row.id} label={row.label} description={row.description} visible={visible}>
            <Input
              className="w-[300px] max-w-full text-[var(--text-2)]"
              readOnly
              value={resolved[row.source as Exclude<StorageRowSource, 'modelsDir' | 'envVars'>]}
              aria-label={row.label}
            />
          </SettingsRow>
        );
      })}

      {storagePaths && (
        <p className="pt-3.5 text-xs leading-[1.6] text-[var(--text-3)]">
          Models currently live in <code className="rounded-[3px] bg-[var(--bg-3)] px-1">{storagePaths.modelsDir}</code>
          {storagePaths.modelsDir === storagePaths.defaultModelsDir
            ? ' — the default.'
            : ` (default: ${storagePaths.defaultModelsDir}).`}{' '}
          Leave the field empty for the default. Downloads use a new path immediately; the built-in engines pick it up
          after a server restart.
        </p>
      )}
    </SettingsSectionCard>
  );
}
