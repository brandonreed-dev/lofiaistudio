import { attentionCaption, integrationStats } from '../integrationHelpers';
import type { IntegrationRow } from '../types';

/**
 * The four figures.
 *
 * Each one is counted from the rows, and each card says what it counts — the
 * mock's "System Health & Sync: 100% Healthy" was a percentage of nothing, so it
 * is a **count** of the rows that are failing, with the kinds named. The two cards
 * the mock has that this panel cannot support honestly (monthly request volume and
 * a "vault security" score) are not rendered at all: nothing measures per-integration
 * traffic, and the encryption statement is a caption, not a metric.
 */
export function IntegrationKpiRow({ rows }: { rows: IntegrationRow[] }) {
  const stats = integrationStats(rows);
  const connectedPct = stats.total === 0 ? 0 : Math.round((stats.connected / stats.total) * 100);

  const cards: { colour: string; label: string; value: string; caption: string; progress?: number }[] = [
    {
      colour: '#6d4aff',
      label: 'Connected',
      value: `${stats.connected} / ${stats.total}`,
      caption: 'Cloud, runtimes, mail, calendars, relays, integrations',
      progress: connectedPct,
    },
    {
      colour: stats.attention > 0 ? '#e5484d' : '#12a36b',
      label: 'Needs attention',
      value: String(stats.attention),
      caption: attentionCaption(rows),
    },
    {
      colour: '#0ea5e9',
      label: 'Cloud keys stored',
      value: `${stats.keysStored} / ${stats.cloudTotal}`,
      caption: 'AES-256-GCM at rest (server key provider)',
    },
    {
      colour: '#e08a1e',
      label: 'Relays live',
      value: `${stats.channelsLive} / ${stats.channelTotal}`,
      caption: stats.channelTotal === 0 ? 'No chat channels configured' : 'Telegram is the only implemented relay',
    },
  ];

  return (
    <div className="mb-[18px] grid grid-cols-4 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3.5"
          style={{ borderTop: `3px solid ${card.colour}` }}
        >
          <div className="text-xs font-medium text-[var(--text-2)]">{card.label}</div>
          <div className="mt-0.5 text-[24px] font-bold tracking-[-0.02em]">{card.value}</div>
          <div className="mt-1 text-[11.5px] text-[var(--text-3)]">{card.caption}</div>
          {typeof card.progress === 'number' && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-3)]">
              <div
                className="h-full rounded-full transition-[width] duration-700"
                style={{ width: `${card.progress}%`, background: card.colour }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
