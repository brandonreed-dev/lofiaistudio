import { PROJECT_INFO, type StoragePathsInfo } from '@lofiaistudio/shared';
import { ABOUT_ROWS } from '../../settingsCatalog';
import { SettingsNoteRow, SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import type { SettingsSectionProps } from '../../types';

/**
 * About: licence, storage backend, encryption and source.
 *
 * The repository URL comes from the shared `PROJECT_INFO`, because the License panel links to
 * the same place — two copies is how two screens start to disagree.
 *
 * Two things the mock asks for are deliberately absent. **A version number** — nothing
 * exposes one (`/health` answers `{ status, timestamp }` and there is no build-time define),
 * so it would be a hard-coded string that goes stale; the License panel shows the manifest's
 * version instead, read by the server over `GET /api/license`. **A security score** — the
 * AES-256-GCM scheme is a fact about the implementation, and a number attached to it would
 * be a metric nothing measures.
 */
export function AboutSection({
  visibleRows,
  storagePaths,
}: Pick<SettingsSectionProps, 'visibleRows'> & { storagePaths?: StoragePathsInfo | undefined }) {
  return (
    <SettingsSectionCard id="about" title="About" badge="MIT">
      {ABOUT_ROWS.map((row) => {
        const visible = visibleRows.has(row.id);

        if (row.source === 'storePath') {
          return (
            <SettingsRow key={row.id} id={row.id} label={row.label} description={row.description} visible={visible}>
              <span className="max-w-[300px] truncate text-xs text-[var(--text-2)]" title={storagePaths?.storePath}>
                {storagePaths?.storePath ?? 'not reported'}
              </span>
            </SettingsRow>
          );
        }

        if (row.source === 'github') {
          return (
            <SettingsRow key={row.id} id={row.id} label={row.label} description={row.description} visible={visible}>
              <a
                href={PROJECT_INFO.repositoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-6 items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] no-underline transition-colors hover:bg-[var(--bg-4)]"
              >
                View on GitHub
              </a>
            </SettingsRow>
          );
        }

        return (
          <SettingsNoteRow key={row.id} id={row.id} label={row.label} visible={visible}>
            {row.description}
          </SettingsNoteRow>
        );
      })}
    </SettingsSectionCard>
  );
}
