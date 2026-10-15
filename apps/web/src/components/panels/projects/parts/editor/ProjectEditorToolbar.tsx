import { useEffect, useState } from 'react';
import { ArrowLeft, Save } from 'lucide-react';
import type { Project } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { PROJECT_NODE_ENVIRONMENTS, PROJECT_NODE_ENVIRONMENT_META } from '../../projectCatalog';
import type { EditorEnvFilter } from '../../types';
import { ProjectStatusBadge } from '../ProjectStatusBadge';

interface ProjectEditorToolbarProps {
  project: Project;
  /** True when the canvas differs from the saved project. */
  dirty: boolean;
  saving: boolean;
  environment: EditorEnvFilter;
  onEnvironmentChange: (environment: EditorEnvFilter) => void;
  /** `connected` of `total` runtimes, from the shared runtimes query. */
  health: { connected: number; total: number };
  healthOpen: boolean;
  onToggleHealth: () => void;
  onRename: (name: string) => void;
  onSave: () => void;
  onBack: () => void;
}

const ENV_TABS: { value: EditorEnvFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...PROJECT_NODE_ENVIRONMENTS.map((environment) => ({
    value: environment as EditorEnvFilter,
    label:
      PROJECT_NODE_ENVIRONMENT_META[environment].label[0]!.toUpperCase() +
      PROJECT_NODE_ENVIRONMENT_META[environment].label.slice(1),
  })),
];

/**
 * The editor's sub-bar from the mock: back, the project name, its status, the
 * unsaved marker, the environment filter, System health and Save.
 *
 * The name is a draft until blur or Enter, so a half-typed name is never written
 * to the server; Escape abandons the edit. The draft re-syncs when the stored name
 * changes (a save, or opening another project).
 */
export function ProjectEditorToolbar({
  project,
  dirty,
  saving,
  environment,
  onEnvironmentChange,
  health,
  healthOpen,
  onToggleHealth,
  onRename,
  onSave,
  onBack,
}: ProjectEditorToolbarProps) {
  const [draft, setDraft] = useState(project.name);

  useEffect(() => {
    setDraft(project.name);
  }, [project.name]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(project.name);
      return;
    }
    if (trimmed !== project.name) onRename(trimmed);
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-c)] bg-[var(--bg-1)] px-5 py-2">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
      >
        <ArrowLeft size={14} />
        Projects
      </button>

      <Input
        aria-label="Project name"
        className="w-[220px] border-transparent bg-transparent text-[15px] font-bold hover:border-[var(--border-c)] focus-visible:border-[var(--border-c)]"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setDraft(project.name);
            event.currentTarget.blur();
          }
        }}
      />
      <ProjectStatusBadge status={project.status} />
      <span aria-live="polite" className="text-xs text-[var(--text-3)]">
        {dirty ? '● Unsaved' : saving ? 'Saving…' : ''}
      </span>

      <span className="flex-1" />

      <div
        className="inline-flex rounded-lg bg-[var(--bg-3)] p-[3px]"
        role="group"
        aria-label="Filter nodes by environment"
      >
        {ENV_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={environment === tab.value}
            onClick={() => onEnvironmentChange(tab.value)}
            className={cn(
              'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              environment === tab.value
                ? 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-3)] hover:text-[var(--text-0)]',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-pressed={healthOpen}
        onClick={onToggleHealth}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
      >
        <span
          aria-hidden
          className="h-2 w-2 rounded-full"
          style={{ background: health.connected > 0 ? 'var(--green)' : 'var(--red)' }}
        />
        {health.connected}/{health.total} services up
      </button>

      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Save size={14} />
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}
