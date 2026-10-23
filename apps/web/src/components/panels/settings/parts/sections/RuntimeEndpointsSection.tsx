import { Input } from '@/components/ui/input';
import { RUNTIME_ENDPOINT_FIELDS, runtimeRowId } from '../../settingsCatalog';
import { useEndpointProbe } from '../../hooks/useEndpointProbe';
import { SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import { SettingsChip } from '../shared/SettingsBadges';
import type { SettingsSectionProps } from '../../types';

/**
 * Runtime endpoints: where the local engines are reachable, and whether they answer.
 *
 * The panel always writes **all five** fields, because the server replaces the whole
 * `runtimes` object rather than merging into it — a partial patch would drop the other four.
 * That is also why the key sits beside the endpoints instead of in a credentials dialog.
 *
 * *Test* is a manual probe and says so; it is not a stored health state. The section's badge
 * is the server's own count, which is a different (and cheaper) fact.
 */
export function RuntimeEndpointsSection({
  draft,
  patch,
  visibleRows,
  badge,
}: SettingsSectionProps & { badge?: string | undefined }) {
  const { testing, results, probe } = useEndpointProbe();

  return (
    <SettingsSectionCard id="runtimes" title="Runtime endpoints" badge={badge} badgeTone="muted">
      {RUNTIME_ENDPOINT_FIELDS.map((field) => {
        const result = results[field.key];
        const busy = testing === field.key;

        return (
          <SettingsRow
            key={field.key}
            id={runtimeRowId(field.key)}
            label={field.label}
            description={field.description}
            visible={visibleRows.has(runtimeRowId(field.key))}
          >
            <Input
              className="w-[260px] max-w-full"
              type={field.secret ? 'password' : 'text'}
              value={draft.runtimes[field.key]}
              placeholder={field.placeholder}
              aria-label={`${field.label} endpoint`}
              onChange={(event) => patch({ runtimes: { ...draft.runtimes, [field.key]: event.target.value } })}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void probe(field.key, draft.runtimes[field.key], draft.runtimes.unslothApiKey)}
              className="inline-flex h-6 min-w-[64px] cursor-pointer items-center justify-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Testing…' : 'Test'}
            </button>
            {result === true && (
              <SettingsChip tone="ok">
                <span aria-hidden="true">●</span> Answered
              </SettingsChip>
            )}
            {result === false && (
              <SettingsChip tone="er">
                <span aria-hidden="true">●</span> No response
              </SettingsChip>
            )}
          </SettingsRow>
        );
      })}

      <p className="pt-3.5 text-xs leading-[1.6] text-[var(--text-3)]">
        Test sends a plain request straight to the address you typed — never through this app’s API — so a runtime on
        another machine can be checked without handing it a session token. A failed test means the address did not
        answer, not that the value is invalid.
      </p>
    </SettingsSectionCard>
  );
}
