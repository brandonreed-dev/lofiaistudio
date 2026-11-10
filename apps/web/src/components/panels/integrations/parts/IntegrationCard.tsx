import { RefreshCw, ShieldCheck, Zap } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { KIND_META, rowColour } from '../integrationCatalog';
import { IntegrationIconTile, IntegrationRowStatus } from './shared/IntegrationBadges';
import { IntegrationMenu } from './IntegrationMenu';
import type { IntegrationActionId, IntegrationActionResult, IntegrationRow } from '../types';

/** What the primary button says, per action. The label matches the endpoint's job. */
const PRIMARY_LABELS: Partial<Record<IntegrationActionId, string>> = {
  validate: 'Validate',
  reconnect: 'Reconnect',
  sync: 'Sync now',
  test: 'Test',
  connect: 'Connect',
  disconnect: 'Disconnect',
};

/**
 * One integration, as a card.
 *
 * The card is not a click target — the ⋯ menu and the two buttons are — so no
 * control nests inside another (the Models/Tasks rule). Its body is the row's own
 * derived state, so a card that says "Offline" is reading the same field the
 * Servers page reads.
 */
export function IntegrationCard({
  row,
  result,
  busy,
  onAction,
}: {
  row: IntegrationRow;
  result?: IntegrationActionResult | undefined;
  busy?: boolean | undefined;
  onAction: (action: IntegrationActionId) => void;
}) {
  const meta = KIND_META[row.kind];
  const primaryId = row.capabilities.primary;

  return (
    <div
      data-testid={`integration-card-${row.id}`}
      className="flex flex-col gap-3 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors hover:border-[var(--accent)]"
    >
      <div className="flex items-start gap-3">
        <IntegrationIconTile icon={meta.icon} colour={rowColour(row)} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{row.name}</div>
          <div className="truncate text-[11.5px] text-[var(--text-3)]">{meta.label}</div>
        </div>
        <IntegrationMenu row={row} onAction={onAction} busy={busy} />
      </div>

      <p className="min-h-[34px] text-xs leading-[1.45] text-[var(--text-2)]">{row.statusReason ?? row.detail}</p>

      {row.modalities && row.modalities.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {row.modalities.map((modality) => (
            <span
              key={modality}
              className="rounded-full border border-[var(--border-c)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
            >
              {modality}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--bg-3)] px-3 py-2">
        <span className="truncate text-xs font-semibold text-[var(--text-0)]">{row.detail}</span>
        <IntegrationRowStatus row={row} />
      </div>

      {result && (
        <p aria-live="polite" className={cn('text-[11.5px]', result.ok ? 'text-[var(--green)]' : 'text-[var(--red)]')}>
          {result.message}
        </p>
      )}

      <div className="mt-auto flex items-center gap-2 pt-1">
        {row.capabilities.toggle && row.toggle && (
          <Switch
            checked={row.toggle.checked}
            label={row.toggle.label}
            disabled={busy === true}
            onChange={(checked) => {
              // The switch is a write, so the action hook owns it; the row's own
              // value only changes when the source refetches.
              if (checked !== row.toggle?.checked) onAction('toggle');
            }}
          />
        )}
        {primaryId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(primaryId)}
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PrimaryIcon action={primaryId} busy={busy} />
            {PRIMARY_LABELS[primaryId] ?? 'Run'}
          </button>
        )}
        <button
          type="button"
          onClick={() => onAction('configure')}
          className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
        >
          Configure
        </button>
      </div>
    </div>
  );
}

function PrimaryIcon({ action, busy }: { action: IntegrationActionId; busy?: boolean | undefined }) {
  if (action === 'validate') return <ShieldCheck size={14} />;
  if (action === 'test') return <Zap size={14} />;
  return <RefreshCw size={14} className={busy ? 'animate-spin' : undefined} />;
}
