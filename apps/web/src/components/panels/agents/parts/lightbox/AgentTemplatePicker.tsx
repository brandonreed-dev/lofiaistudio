import { AGENT_TEMPLATES, type AgentTemplate } from '../../agentCatalog';

/**
 * The create step's template picker.
 *
 * The mock opens a new agent on a picker rather than an empty form, and the panel used
 * to offer the same six personas as tiles in an empty roster — two places for one
 * decision. This is now the only picker: a template is a starting point that fills the
 * draft, not a record that is committed before you have seen it.
 */
export function AgentTemplatePicker({
  onPick,
  onScratch,
}: {
  onPick: (template: AgentTemplate) => void;
  /** Skip the templates entirely — the same empty draft, named by hand. */
  onScratch: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Start from</h3>
      <div className="mt-2 grid grid-cols-3 gap-2.5 max-[900px]:grid-cols-2">
        {AGENT_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            onClick={() => onPick(template)}
            className="flex cursor-pointer flex-col items-start gap-1 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-3)]"
          >
            <strong className="text-[13px] text-[var(--text-0)]">{template.name}</strong>
            <span className="text-[11.5px] text-[var(--text-3)]">{template.summary}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onScratch}
        className="mt-3 cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[var(--accent)]"
      >
        Start from scratch instead →
      </button>
    </div>
  );
}
