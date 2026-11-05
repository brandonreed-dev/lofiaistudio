import { Select } from '@/components/ui/input';
import { useProjectScope } from './useProjectScope';

/**
 * The project scope picker — one control, rendered in every panel's header.
 *
 * The Tasks board grew this inline first; copying that markup into sixteen headers would have
 * duplicated the label/id pairing, the styling and the "no projects yet" rule. It is one component
 * so the behaviour cannot drift between panels, and so the accessibility of the control is tested
 * once: a `<label htmlFor>` beside a `Select` that takes its id from the same prop. (A raw
 * `<select>` inside a `Field` renders unlabelled — axe's `select-name` found that in the Socials
 * pass — which is why the id is threaded explicitly here.)
 *
 * It renders **nothing** when the Studio has no projects: with a single option the control could
 * only ever say "All projects", which is a control that cannot act.
 */
export function ProjectScopeSelect({
  id,
  className,
  label = 'Project scope',
}: {
  /** Unique per panel (`dashboard-scope`, `inbox-scope`, …) so the label points at this select. */
  id: string;
  className?: string;
  label?: string;
}) {
  const { projects, effectiveScopeId, setScopeId, label: scopeName } = useProjectScope();

  if (projects.length === 0) return null;

  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <Select
        id={id}
        className={`h-8 w-auto cursor-pointer py-0 text-[12.5px] ${className ?? ''}`}
        value={effectiveScopeId}
        onChange={(event) => setScopeId(event.target.value)}
        title={`Showing ${scopeName}. Every panel follows this scope.`}
      >
        <option value="">All projects</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </Select>
    </>
  );
}
