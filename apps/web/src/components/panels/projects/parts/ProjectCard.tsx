import type { Project } from '@lofiaistudio/shared';
import { Archive, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEFAULT_PROJECT_COLOR, REFERENCE_PROJECT_ID } from '../projectCatalog';
import { projectCardStats } from '../projectGraphHelpers';
import type { ProjectGalleryView } from '../types';
import { ProjectPreview } from './ProjectPreview';
import { ProjectStatusBadge } from './ProjectStatusBadge';

interface ProjectCardProps {
  project: Project;
  view: ProjectGalleryView;
  selected: boolean;
  onToggleSelected: (id: string) => void;
  onOpen: (id: string) => void;
  onDuplicate: (id: string) => void;
  onToggleArchive: (project: Project) => void;
}

function Chip({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <span
      className={cn(
        'rounded-full border border-[var(--border-c)] px-2 py-0.5 text-[11.5px] text-[var(--text-2)]',
        accent && 'border-[var(--accent)]/40 text-[var(--accent)]',
      )}
    >
      {children}
    </span>
  );
}

/**
 * One project card, in the grid or the list layout.
 *
 * Only the title and the footer actions are buttons — the body is not one big
 * click target (the mock's card has no click handler either), which keeps the
 * markup valid and the hover checkbox from competing with a card-wide control.
 */
export function ProjectCard({
  project,
  view,
  selected,
  onToggleSelected,
  onOpen,
  onDuplicate,
  onToggleArchive,
}: ProjectCardProps) {
  const stats = projectCardStats(project);
  const isReference = project.id === REFERENCE_PROJECT_ID;
  const archived = project.status === 'archived';
  const isList = view === 'list';

  return (
    <div
      className={cn(
        'group relative border border-t-[3px] border-[var(--border-c)] bg-[var(--bg-1)] transition-colors hover:border-[var(--accent)]',
        isList ? 'flex flex-row items-center rounded-xl' : 'flex flex-col rounded-[14px]',
      )}
      style={{ borderTopColor: project.color ?? DEFAULT_PROJECT_COLOR }}
    >
      <label
        className={cn(
          'cursor-pointer',
          isList ? 'flex shrink-0 items-center pl-3.5' : 'absolute left-2.5 top-2.5 z-10',
        )}
      >
        <input
          type="checkbox"
          className={cn(
            'h-[17px] w-[17px] cursor-pointer accent-[var(--accent)] transition-opacity focus-visible:opacity-100',
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
          checked={selected}
          aria-label={`Select ${project.name}`}
          onChange={() => onToggleSelected(project.id)}
        />
      </label>

      {!isList && <ProjectPreview project={project} />}

      <div className={cn('min-w-0 flex-1', isList ? 'px-3.5 py-2.5' : 'px-4 py-3')}>
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 truncate text-[15px] font-semibold text-[var(--text-0)]">
            <button
              type="button"
              className="cursor-pointer truncate text-left"
              onClick={() => onOpen(project.id)}
              title={`Open ${project.name}`}
            >
              <span className="truncate">{project.name}</span>
            </button>
          </h2>
          {isReference && (
            <span className="shrink-0 rounded bg-gradient-to-br from-[#6366f1] to-[#8b5cf6] px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.04em] text-white">
              Reference
            </span>
          )}
          <span className="flex-1" />
          <ProjectStatusBadge status={project.status} />
        </div>

        <p className="mt-1 line-clamp-2 text-[13px] text-[var(--text-2)]">{project.description || 'No description.'}</p>

        <div className="mt-2 flex flex-wrap gap-1">
          {stats.isLocal && <Chip accent>local</Chip>}
          <Chip>
            {stats.nodeCount} node{stats.nodeCount !== 1 ? 's' : ''}
          </Chip>
          <Chip>
            {stats.envCount} env{stats.envCount !== 1 ? 's' : ''}
          </Chip>
          <Chip>
            {stats.memberCount} member{stats.memberCount !== 1 ? 's' : ''}
          </Chip>
        </div>
      </div>

      <div
        className={cn(
          'flex items-center gap-1.5',
          isList ? 'shrink-0 pr-3' : 'mt-1 border-t border-[var(--border-c)] px-4 py-2.5',
        )}
      >
        <button
          type="button"
          className={cn(
            'inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]',
            !isList && 'flex-1',
          )}
          onClick={() => onOpen(project.id)}
        >
          Open editor
        </button>
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors"
          onClick={() => onDuplicate(project.id)}
        >
          Duplicate
        </button>
        <button
          type="button"
          title={archived ? 'Restore project' : 'Archive project'}
          aria-label={archived ? `Restore ${project.name}` : `Archive ${project.name}`}
          onClick={() => onToggleArchive(project)}
          className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          {archived ? <RefreshCw size={13} /> : <Archive size={13} />}
        </button>
      </div>
    </div>
  );
}
