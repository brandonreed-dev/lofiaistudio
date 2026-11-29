import { ShieldQuestion } from 'lucide-react';
import type { ChatApprovalRequest } from '@lofiaistudio/shared';
import { useChatStore } from '@/stores/chatStore';

/**
 * The card a held tool call renders.
 *
 * It exists because of one rule: **a write does not run until a human says so**, and a rule with no
 * surface is not a rule. So this card names the action in words the policy wrote (never its arguments —
 * they are not sent), says plainly that nothing has happened yet, and offers exactly two answers.
 *
 * There is no "Edit": changing a call's arguments needs a form per tool, and a button that opens one for
 * two of the tools and not the rest would be a promise the build cannot keep. Approve or skip.
 *
 * The card reads the store rather than taking props, because it is drawn by two surfaces — the Chat panel
 * and the assistant dock — and a held call is a property of the conversation, not of the surface showing
 * it.
 */
const KIND_LABEL: Record<ChatApprovalRequest['kind'], string> = {
  skill: 'A skill',
  workflow: 'A workflow',
  studio: 'A Studio action',
  craft: 'An ArtCraft action',
  mcp: 'An MCP tool',
};

export function ApprovalCard() {
  const request = useChatStore((s) => s.pendingApproval);
  const answer = useChatStore((s) => s.answerApproval);
  if (!request) return null;

  return (
    <section
      aria-label="Approval needed"
      className="rounded-lg border border-[var(--amber)] bg-[var(--bg-2)] px-3 py-2"
    >
      <div className="flex items-start gap-2">
        <ShieldQuestion size={14} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-[var(--text-1)]">Needs your approval</p>
          <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-2)]">{request.reason}</p>
          <p className="mt-1 text-[10px] text-[var(--text-3)]">
            {KIND_LABEL[request.kind]} · <span className="font-mono">{request.name}</span> · nothing has run
          </p>
        </div>
      </div>
      <div className="mt-2 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={() => answer(false)}
          className="cursor-pointer rounded-md border border-[var(--border-c)] px-2.5 py-1 text-[11px] text-[var(--text-2)] hover:bg-[var(--bg-3)]"
        >
          Skip
        </button>
        <button
          type="button"
          onClick={() => answer(true)}
          className="cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--bg-1)] hover:opacity-90"
        >
          Allow once
        </button>
      </div>
    </section>
  );
}
