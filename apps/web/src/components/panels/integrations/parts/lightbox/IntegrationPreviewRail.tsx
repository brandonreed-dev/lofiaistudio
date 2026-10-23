import { Trash2 } from 'lucide-react';
import { KIND_META, STATUS_META, rowColour } from '../../integrationCatalog';
import { integrationSecretFields } from '../../integrationEditorHelpers';
import { IntegrationIconTile, IntegrationStatusChip } from '../shared/IntegrationBadges';
import type { IntegrationRow, IntegrationSourceRecord } from '../../types';

/**
 * The editor's right-hand column.
 *
 * It shows what the record *is* — never what it holds: the encryption line is
 * derived from whether the kind stores a secret at all (`integrationSecretFields`),
 * and no field value is rendered from a credential. The destructive action lives
 * here because it is about the record, not about the form.
 */
export function IntegrationPreviewRail({
  record,
  row,
  removing,
  onRemove,
}: {
  record: IntegrationSourceRecord;
  row?: IntegrationRow | undefined;
  removing?: boolean;
  onRemove: () => void;
}) {
  const meta = KIND_META[record.kind];
  const secrets = integrationSecretFields(record);
  const removable = row?.capabilities.remove ?? record.kind === 'third-party';

  return (
    <aside className="flex w-[290px] flex-none flex-col gap-3.5 overflow-auto border-l border-[var(--border-c)] bg-[var(--bg-2)] p-5">
      <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--text-2)] uppercase">Integration info</span>

      <div className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-3">
        <div className="flex items-center gap-2.5">
          <IntegrationIconTile icon={meta.icon} colour={row ? rowColour(row) : meta.colour} size={34} />
          <div className="min-w-0">
            <b className="block truncate text-[13px]">{row?.name ?? 'New integration'}</b>
            <span className="block truncate text-[11.5px] text-[var(--text-2)]">{meta.label}</span>
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-[var(--text-2)]">Status</dt>
          <dd className="text-right">
            {row ? (
              <IntegrationStatusChip status={row.status} label={row.statusLabel} />
            ) : (
              <span className="text-[var(--text-2)]">{STATUS_META.unconfigured.label}</span>
            )}
          </dd>
          <dt className="text-[var(--text-2)]">Category</dt>
          <dd className="text-right text-[var(--text-1)]">{meta.categoryLabel}</dd>
          <dt className="text-[var(--text-2)]">Credentials</dt>
          <dd className="text-right text-[var(--text-1)]">
            {secrets.length > 0 ? 'AES-256-GCM at rest' : 'None stored'}
          </dd>
        </dl>
      </div>

      {row?.statusReason && (
        <p className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-3 text-[11.5px] text-[var(--text-2)]">
          {row.statusReason}
        </p>
      )}

      <div className="mt-auto">
        {removable ? (
          <button
            type="button"
            disabled={removing}
            onClick={onRemove}
            className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--red)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 size={14} />
            {record.kind === 'cloud' ? 'Remove key' : 'Remove integration'}
          </button>
        ) : (
          <p className="text-[11.5px] text-[var(--text-3)]">
            This one is removed where it was created — the panel is only a directory for it.
          </p>
        )}
      </div>
    </aside>
  );
}
