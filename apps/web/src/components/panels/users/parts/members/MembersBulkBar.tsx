import { Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { Organization, Role } from '@lofiaistudio/shared';
import { ROLE_META } from '../../usersCatalog';
import type { UserRow } from '../../types';

/**
 * The bulk action bar.
 *
 * It appears only when something is selected, names how many accounts it will touch,
 * and reports what it must refuse — the two guards are the server's (`userWriteGuards`),
 * mirrored here so the bar explains itself instead of failing the batch with a 400.
 */
export function MembersBulkBar({
  selected,
  blocked,
  organizations,
  busy,
  onChangeRole,
  onAddToOrganization,
  onDisable,
  onRemove,
  onClear,
}: {
  selected: readonly UserRow[];
  blocked: readonly { row: UserRow; reason: string }[];
  organizations: readonly Organization[];
  busy: boolean;
  onChangeRole: (role: Role) => void;
  onAddToOrganization: (organizationId: string) => void;
  onDisable: () => void;
  onRemove: () => void;
  onClear: () => void;
}) {
  if (selected.length === 0 && blocked.length === 0) return null;

  return (
    <div className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-[14px] bg-[var(--text-0)] px-4 py-2 text-[var(--bg-1)] shadow-lg">
      <b className="text-[13px]">
        {selected.length} selected
        {blocked.length > 0 && ` · ${blocked.length} blocked`}
      </b>
      <Select
        className="h-7 w-[140px] border-white/30 bg-transparent px-1.5 py-0.5 text-xs text-[var(--bg-1)]"
        aria-label="Change role for the selected accounts"
        value=""
        disabled={busy || selected.length === 0}
        onChange={(event) => {
          if (event.target.value) onChangeRole(event.target.value as Role);
        }}
      >
        <option value="">Change role…</option>
        {Object.entries(ROLE_META).map(([role, meta]) => (
          <option key={role} value={role}>
            {meta.label}
          </option>
        ))}
      </Select>
      <Select
        className="h-7 w-[160px] border-white/30 bg-transparent px-1.5 py-0.5 text-xs text-[var(--bg-1)]"
        aria-label="Add the selected accounts to an organization"
        value=""
        disabled={busy || selected.length === 0}
        onChange={(event) => {
          if (event.target.value) onAddToOrganization(event.target.value);
        }}
      >
        <option value="">Add to organization…</option>
        {organizations.map((organization) => (
          <option key={organization.id} value={organization.id}>
            {organization.name}
          </option>
        ))}
      </Select>
      <Button variant="outline" disabled={busy || selected.length === 0} onClick={onDisable}>
        Disable
      </Button>
      <Button variant="destructive" disabled={busy || selected.length === 0} onClick={onRemove}>
        Remove
      </Button>
      <button
        type="button"
        className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold transition-colors hover:bg-white/10"
        aria-label="Clear the selection"
        onClick={onClear}
      >
        ✕
      </button>
      {blocked.length > 0 && (
        <span className="w-full text-[11px] opacity-80">
          {blocked.length === 1 ? blocked[0]!.reason : `${blocked.length} accounts cannot be changed in bulk.`}
        </span>
      )}
    </div>
  );
}
