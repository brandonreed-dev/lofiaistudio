import { Grid3X3, List as ListIcon, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { useProjectsStore } from '@/stores/projectsStore';
import type { ProjectGalleryView } from '../types';

const VIEWS: { view: ProjectGalleryView; label: string; icon: ReactNode }[] = [
  { view: 'grid', label: 'Grid view', icon: <Grid3X3 size={14} /> },
  { view: 'list', label: 'List view', icon: <ListIcon size={14} /> },
];

/**
 * The gallery's top bar: the page title, the grid/list toggle and New project.
 *
 * Creation opens the project's own modal (`ProjectCreateDialog`), not the shared
 * drawer: a project's name, description and accent colour are all the gallery shows,
 * and the drawer's generic form carried fields for other entity kinds.
 */
export function ProjectGalleryHeader({ onNewProject }: { onNewProject: () => void }) {
  const view = useProjectsStore((state) => state.view);
  const setView = useProjectsStore((state) => state.setView);

  return (
    <PageHeader
      title="Projects"
      subtitle="Organize your creative work"
      actions={
        <>
          <div className="inline-flex rounded-lg bg-[var(--bg-3)] p-[3px]" role="group" aria-label="Gallery layout">
            {VIEWS.map(({ view: value, label, icon }) => (
              <button
                key={value}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  'grid h-6 w-7 cursor-pointer place-items-center rounded-md transition-colors',
                  view === value
                    ? 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-3)] hover:text-[var(--text-0)]',
                )}
              >
                {icon}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onNewProject}
          >
            <Plus size={14} />
            New project
          </button>
        </>
      }
    />
  );
}
