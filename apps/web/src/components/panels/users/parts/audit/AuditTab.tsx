import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { AUDIT_FAMILIES } from '../../usersCatalog';
import type { AuditFilters, AuditRow } from '../../types';

/**
 * The audit log.
 *
 * The rows are `ActivityEvent`s — the app's one observability record — filtered to
 * the user/role/organization/auth/security types. The design mock also shows an IP
 * address per row; nothing records one, so the column is the event's own message
 * instead of a field that would be blank (`docs/context/users.md`).
 *
 * Export writes the rows **on screen**, the same set the table renders, so the file
 * cannot contain events the filter hid.
 */
export function AuditTab({
  rows,
  counts,
  filters,
  onFilterChange,
  onExport,
}: {
  rows: readonly AuditRow[];
  counts: Record<string, number>;
  filters: AuditFilters;
  onFilterChange: (patch: Partial<AuditFilters>) => void;
  onExport: () => void;
}) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter the audit log by family">
          {AUDIT_FAMILIES.map((family) => {
            const active = filters.family === family.value;
            const count = counts[family.value] ?? 0;
            return (
              <button
                key={family.value}
                type="button"
                aria-pressed={active}
                className={cn(
                  'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                  active
                    ? 'border-[var(--accent)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'
                    : 'border-[var(--border-c)] text-[var(--text-2)] hover:bg-[var(--bg-2)]',
                )}
                onClick={() => onFilterChange({ family: family.value })}
              >
                {family.label}
                <span className="ml-1.5 opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <Input
          className="w-[220px]"
          placeholder="Search events…"
          aria-label="Search the audit log"
          value={filters.search}
          onChange={(event) => onFilterChange({ search: event.target.value })}
        />
        <Button variant="outline" disabled={rows.length === 0} onClick={onExport}>
          Export CSV
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No events match"
          subtitle="Sign-ins, role changes, invitations and security-policy edits are recorded here as they happen."
        />
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-c)] bg-[var(--bg-2)] text-[11px] uppercase tracking-[0.05em] text-[var(--text-2)]">
                <th scope="col" className="w-[190px] px-4 py-2.5 text-left">
                  When
                </th>
                <th scope="col" className="w-[170px] px-2 py-2.5 text-left">
                  Event
                </th>
                <th scope="col" className="px-4 py-2.5 text-left">
                  Detail
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.event.id} className="border-b border-[var(--border-c)] last:border-b-0">
                  <td className="px-4 py-2 text-xs text-[var(--text-2)]">
                    {new Date(row.event.createdAt).toLocaleString()}
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className={cn(
                        'rounded-lg px-2 py-0.5 text-[11px] font-semibold',
                        row.event.status === 'error'
                          ? 'bg-[rgba(239,68,68,0.12)] text-[var(--red)]'
                          : row.event.status === 'warning'
                            ? 'bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'
                            : 'bg-[var(--bg-3)] text-[var(--text-1)]',
                      )}
                    >
                      {row.label}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-[var(--text-2)]">{row.event.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
