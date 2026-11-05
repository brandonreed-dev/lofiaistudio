import { useRef } from 'react';
import { Plus, Upload } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';

/**
 * The panel's top bar.
 *
 * Import lives here rather than in a tab of its own: the mock's Marketplace tab had no data
 * behind it (there is no registry and no catalogue endpoint), and a file or a pasted definition is
 * the honest version of "get a skill from somewhere else". Creation opens the panel's own
 * lightbox through the store, like the Agents and Integrations panels.
 */
export function SkillsHeader({
  onNewSkill,
  onImportFiles,
}: {
  onNewSkill: () => void;
  onImportFiles: (files: FileList | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <PageHeader
      title="Skills"
      subtitle="Reusable, versioned abilities. Use them in workflows or grant them to agents."
      actions={
        <>
          <ProjectScopeSelect id="skills-scope" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] [&>svg]:h-4 [&>svg]:w-4"
          >
            <Upload />
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            multiple
            className="hidden"
            aria-label="Import skill JSON"
            onChange={(event) => {
              onImportFiles(event.target.files);
              // Reset, so choosing the same file twice still fires a change.
              event.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={onNewSkill}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] [&>svg]:h-4 [&>svg]:w-4"
          >
            <Plus />
            New skill
          </button>
        </>
      }
    />
  );
}
