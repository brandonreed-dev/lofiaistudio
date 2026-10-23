import { MODALITIES } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { ServerStatusChip } from '../shared/ServerBadges';
import { card } from '../shared/buttons';
import type { ServerDependency, ServerImpact, ServerRow } from '../../types';

/**
 * What depends on what.
 *
 * Derived, never a table: a modality is served by the provider the app is **pointed at**
 * (`modelStore.selectedProvider`), and that provider belongs to a service — so the left
 * column is real configuration rather than the mock's hard-coded map, and the impact list
 * names the modalities that genuinely lose their provider.
 *
 * A cloud provider has no local service, so it is shown as chosen-and-external rather than
 * counted as broken.
 */
export function ServerDependencyView({
  rows,
  dependencies,
  impacts,
  onOpen,
}: {
  rows: ServerRow[];
  dependencies: ServerDependency[];
  impacts: ServerImpact[];
  onOpen: (service: ServerRow['service']) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className={card + ' p-4'}>
        <h2 className="mb-3 text-[13.5px] font-semibold">Selected provider per modality</h2>
        <div className="flex flex-col gap-2">
          {dependencies.map((dependency) => (
            <div
              key={dependency.modality}
              className="grid grid-cols-[130px_minmax(0,1fr)_auto] items-center gap-3 border-t border-[var(--border-c)] pt-2 first:border-0 first:pt-0"
            >
              <div className="text-[13px] font-semibold">{MODALITIES[dependency.modality].label}</div>
              <div className="min-w-0 text-[12.5px] text-[var(--text-2)]">
                {dependency.provider === null ? (
                  <span className="text-[var(--text-3)]">Nothing selected yet</span>
                ) : dependency.row ? (
                  <button
                    type="button"
                    className="cursor-pointer hover:text-[var(--accent)]"
                    onClick={() => onOpen(dependency.row!.service)}
                  >
                    {dependency.row.label}
                  </button>
                ) : (
                  <span>{dependency.provider} (not a local runtime)</span>
                )}
              </div>
              <div>
                {dependency.row ? (
                  <ServerStatusChip status={dependency.row.status} />
                ) : (
                  <span className="text-[11.5px] text-[var(--text-3)]">
                    {dependency.provider === null ? '—' : 'cloud'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className={card + ' p-4'}>
        <h2 className="mb-3 text-[13.5px] font-semibold">Impact of offline services</h2>
        {impacts.length === 0 ? (
          <p className="text-[12.5px] text-[var(--green)]">✓ Every selected provider has an online service.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {impacts.map((impact) => (
              <div
                key={impact.service}
                className="flex items-start gap-3 border-t border-[var(--border-c)] pt-2 first:border-0 first:pt-0"
              >
                <ServerStatusChip status={impact.status} />
                <div className="min-w-0">
                  <button
                    type="button"
                    className="cursor-pointer text-[13px] font-semibold hover:text-[var(--accent)]"
                    onClick={() => onOpen(impact.service)}
                  >
                    {impact.label}
                  </button>
                  <div className="text-[12px] text-[var(--text-2)]">
                    {impact.modalities.length === 0
                      ? 'Nothing is pointed at it right now.'
                      : `Loses ${impact.modalities.map((modality) => MODALITIES[modality].label).join(', ')}.`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={card + ' p-4'}>
        <h2 className="mb-3 text-[13.5px] font-semibold">What each service serves</h2>
        <div className="flex flex-wrap gap-2">
          {rows.map((row) => (
            <button
              key={row.service}
              type="button"
              onClick={() => onOpen(row.service)}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-c)] px-2.5 py-1.5 text-[12.5px] transition-colors hover:border-[var(--accent)]',
              )}
            >
              <span>{row.label}</span>
              <span className="text-[var(--text-3)]">
                {row.modalities.length === 0 ? 'no modalities reported' : row.modalities.join(', ')}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
