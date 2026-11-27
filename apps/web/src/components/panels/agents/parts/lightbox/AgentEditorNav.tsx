import { Brain, Fingerprint, Mic, Plug, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AGENT_EDITOR_SECTIONS, type AgentEditorSectionId } from '../../agentEditorHelpers';

/** Each section's icon, keyed by the ids in `AGENT_EDITOR_SECTIONS`. */
const SECTION_ICONS: Record<AgentEditorSectionId, typeof Brain> = {
  identity: Fingerprint,
  brain: Brain,
  voice: Mic,
  skills: Sparkles,
  integrations: Plug,
  permissions: ShieldCheck,
  triggers: Zap,
};

/**
 * The editor's section nav.
 *
 * Purely presentational: the Configure tab measures the scroll position and tells it
 * which section is current, so the scroll-spy rule stays a pure function
 * (`activeSectionId`) rather than a second copy of the arithmetic living in JSX.
 */
export function AgentEditorNav({
  activeId,
  onJump,
}: {
  activeId: string | null;
  onJump: (id: AgentEditorSectionId) => void;
}) {
  return (
    <nav aria-label="Editor sections" className="flex w-[150px] shrink-0 flex-col gap-0.5 p-2.5">
      {AGENT_EDITOR_SECTIONS.map((section) => {
        const Icon = SECTION_ICONS[section.id];
        const active = section.id === activeId;
        return (
          <button
            key={section.id}
            type="button"
            aria-current={active ? 'true' : undefined}
            onClick={() => onJump(section.id)}
            className={cn(
              'flex cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-[12.5px] transition-colors',
              active
                ? 'bg-[var(--bg-3)] font-semibold text-[var(--text-0)]'
                : 'text-[var(--text-2)] hover:bg-[var(--bg-2)] hover:text-[var(--text-0)]',
            )}
          >
            <Icon size={13} aria-hidden="true" />
            <span className="truncate">{section.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
