import type { Project } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';

/** Status colours for the `active` / `paused` / `archived` badge. */
const STATUS_CLASS: Record<Project['status'], string> = {
  active: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  paused: 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  archived: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]',
};

/** The project status pill, shared by the gallery card and the editor toolbar. */
export function ProjectStatusBadge({ status, className }: { status: Project['status']; className?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
        STATUS_CLASS[status],
        className,
      )}
    >
      {status}
    </span>
  );
}
