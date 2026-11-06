import { AlertTriangle } from 'lucide-react';
import { resolveProjectId, scopeLabel } from '@lofiaistudio/shared';
import { useChatStore } from '@/stores/chatStore';
import { ALL_PROJECTS } from '@/stores/projectScopeStore';
import { useProjectScope } from '../../shared/useProjectScope';

/**
 * The strip that appears when the open conversation is **outside** the scope.
 *
 * `P-4`: the rail filters by scope but the thread does not, so choosing another project left a conversation
 * open that the rail no longer listed — the panel contradicting itself. The two ways out are both offered
 * rather than one being chosen for the user:
 *
 * - **close the conversation under them** would be worse than the inconsistency (they may be mid-sentence);
 * - **silently switching the scope** would overrule a control they set somewhere else.
 *
 * So the strip states the fact and gives both actions: *Show {project}* (move the scope to where the
 * conversation lives) and *All projects* (stop filtering). It renders nothing when the session is in scope —
 * no banner for the normal case.
 */
export function ChatScopeNotice() {
  const currentSessionId = useChatStore((state) => state.currentSessionId);
  const sessionMeta = useChatStore((state) => state.sessionMeta);
  const { projects, effectiveScopeId, isVisible, setScopeId, label } = useProjectScope();

  const session = currentSessionId ? sessionMeta[currentSessionId] : undefined;
  if (!session || !effectiveScopeId || isVisible(session)) return null;

  const sessionProjectId = resolveProjectId(session, projects);
  const sessionProjectLabel = scopeLabel(projects, sessionProjectId);

  return (
    <div
      className="mb-2 flex flex-wrap items-center gap-2 rounded-[10px] border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.10)] px-3 py-1.5 text-[12.5px] text-[var(--text-1)]"
      data-testid="chat-scope-notice"
      role="status"
    >
      <AlertTriangle size={13} className="shrink-0 text-[var(--amber)]" />
      <span className="min-w-0 flex-1">
        This conversation is in <strong className="font-semibold">{sessionProjectLabel}</strong>, and the panel is
        scoped to <strong className="font-semibold">{label}</strong>.
      </span>
      <button
        type="button"
        className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
        onClick={() => setScopeId(sessionProjectId)}
      >
        Show {sessionProjectLabel}
      </button>
      <button
        type="button"
        className="cursor-pointer rounded-md px-2 py-0.5 text-[11.5px] font-semibold text-[var(--text-2)] underline transition-colors hover:text-[var(--text-0)]"
        onClick={() => setScopeId(ALL_PROJECTS)}
      >
        All projects
      </button>
    </div>
  );
}
