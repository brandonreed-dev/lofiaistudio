import { RefreshCw, ShieldCheck, Zap } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { KIND_META, rowColour } from '../integrationCatalog';
import { IntegrationIconTile, IntegrationKindChip, IntegrationRowStatus } from './shared/IntegrationBadges';
import { IntegrationMenu } from './IntegrationMenu';
import type { IntegrationActionId, IntegrationActionResult, IntegrationRow } from '../types';

const PRIMARY_LABELS: Partial<Record<IntegrationActionId, string>> = {
  validate: 'Validate',
  reconnect: 'Reconnect',
  sync: 'Sync now',
  test: 'Test',
};

/**
 * One integration, as a list row.
 *
 * Same data as the card, laid out for scanning: name and description, then the
 * kind, the status, the detail and the actions. The two renderings read one
 * dataset, so the filter and the counts cannot disagree between them.
 */
export function IntegrationListRow({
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
      data-testid={`integration-row-${row.id}`}
      className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
    >
      <IntegrationIconTile icon={meta.icon} colour={rowColour(row)} size={34} />
      <div className="min-w-0 flex-[1.8]">
        <div className="truncate text-[13.5px] font-semibold">{row.name}</div>
        <div className="truncate text-xs text-[var(--text-2)]">{row.statusReason ?? row.detail}</div>
        {result && (
          <div
            aria-live="polite"
            className={cn('truncate text-[11.5px]', result.ok ? 'text-[var(--green)]' : 'text-[var(--red)]')}
          >
            {result.message}
          </div>
        )}
      </div>
      <div className="hidden shrink-0 lg:block">
        <IntegrationKindChip kind={row.kind} />
      </div>
      <div className="shrink-0">
        <IntegrationRowStatus row={row} />
      </div>
      <div className="hidden min-w-0 flex-[1.5] truncate font-mono text-xs text-[var(--text-2)] xl:block">
        {row.detail}
      </div>
      <div className="shrink-0">
        {row.capabilities.toggle && row.toggle ? (
          <Switch
            checked={row.toggle.checked}
            label={row.toggle.label}
            disabled={busy === true}
            onChange={(checked) => {
              if (checked !== row.toggle?.checked) onAction('toggle');
            }}
          />
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {primaryId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(primaryId)}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PrimaryIcon action={primaryId} busy={busy} />
            {PRIMARY_LABELS[primaryId] ?? 'Run'}
          </button>
        )}
        <button
          type="button"
          onClick={() => onAction('configure')}
          className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
        >
          Configure
        </button>
        <IntegrationMenu row={row} onAction={onAction} busy={busy} />
      </div>
    </div>
  );
}

function PrimaryIcon({ action, busy }: { action: IntegrationActionId; busy?: boolean | undefined }) {
  if (action === 'validate') return <ShieldCheck size={13} />;
  if (action === 'test') return <Zap size={13} />;
  return <RefreshCw size={13} className={busy ? 'animate-spin' : undefined} />;
}
