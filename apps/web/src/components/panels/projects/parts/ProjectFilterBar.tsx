import { useMemo } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useProjectsStore } from '@/stores/projectsStore';
import { PROJECT_ENVIRONMENT_META, PROJECT_ENVIRONMENTS } from '../projectCatalog';
import { projectStatusCounts } from '../projectGraphHelpers';
import type { ProjectStatusFilter } from '../types';

/**
 * The gallery's filter row: the status chips, the search box and the environment
 * select.
 *
 * It reads the projects itself so the panel root stays a thin orchestrator, and
 * the chip counts are the *real* collection counts rather than the mock's
 * hard-coded numbers.
 */

const STATUS_CHIPS: { key: ProjectStatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'paused', label: 'Paused' },
  { key: 'archived', label: 'Archived' },
];

export function ProjectFilterBar() {
  const { data: projects = [] } = useCollection('projects');
  const statusFilter = useProjectsStore((state) => state.statusFilter);
  const setStatusFilter = useProjectsStore((state) => state.setStatusFilter);
  const envFilter = useProjectsStore((state) => state.envFilter);
  const setEnvFilter = useProjectsStore((state) => state.setEnvFilter);
  const query = useProjectsStore((state) => state.query);
  const setQuery = useProjectsStore((state) => state.setQuery);

  const counts = useMemo(() => projectStatusCounts(projects), [projects]);

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {STATUS_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            aria-pressed={statusFilter === chip.key}
            onClick={() => setStatusFilter(chip.key)}
            className={cn(
              'cursor-pointer rounded-full border px-3 py-1 text-[12.5px] font-semibold transition-colors',
              statusFilter === chip.key
                ? 'border-[var(--text-0)] bg-[var(--text-0)] text-[var(--bg-1)]'
                : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)] hover:text-[var(--text-0)]',
            )}
          >
            {chip.label} {counts[chip.key]}
          </button>
        ))}
      </div>

      <span className="flex-1" />

      <Input
        aria-label="Search projects"
        className="w-[260px] max-w-full"
        placeholder="Search projects…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Select
        aria-label="Filter by environment"
        className="w-[170px]"
        value={envFilter}
        onChange={(event) => setEnvFilter(event.target.value as typeof envFilter)}
      >
        <option value="all">All environments</option>
        {PROJECT_ENVIRONMENTS.map((environment) => (
          <option key={environment} value={environment}>
            {PROJECT_ENVIRONMENT_META[environment].label}
          </option>
        ))}
      </Select>
    </div>
  );
}
