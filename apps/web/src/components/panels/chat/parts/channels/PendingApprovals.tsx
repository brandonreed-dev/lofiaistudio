import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useApprovals, useResolveApproval } from '@/lib/queries/channels';
import { Textarea } from '@/components/ui/input';

interface PendingApprovalsProps {
  /** Reports what the server did, so a failure is never silent. */
  onFeedback: (message: string) => void;
}

/**
 * The approval queue: replies an agent drafted on an `approval` channel, waiting
 * for a human to send or drop them.
 *
 * The draft is editable in place — approving sends whatever is in the box, so
 * "approve with edits" needs no separate save step.
 */
export function PendingApprovals({ onFeedback }: PendingApprovalsProps) {
  const { data: approvals = [] } = useApprovals();
  const { approve, reject } = useResolveApproval();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const pending = approvals.filter((approval) => approval.status === 'pending');
  if (pending.length === 0) return null;

  return (
    <section
      aria-label="Pending approvals"
      className="mb-4 overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
      data-testid="pending-approvals"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-3.5 py-2.5">
        <h3 className="text-[13.5px] font-semibold">Pending approvals</h3>
        <span className="rounded-full bg-amber-500/15 px-2 py-px text-[11px] font-semibold text-amber-600 dark:text-amber-400">
          {pending.length}
        </span>
      </div>

      {pending.map((approval) => (
        <div key={approval.id} className="border-b border-[var(--border-c)] px-3.5 py-3 last:border-b-0">
          <div className="mb-1.5 text-xs text-[var(--text-3)]">
            <span className="font-semibold text-[var(--text-2)]">They said:</span> {approval.inboundText}
          </div>
          <Textarea
            value={drafts[approval.id] ?? approval.draftReply}
            onChange={(event) => setDrafts((prev) => ({ ...prev, [approval.id]: event.target.value }))}
            rows={3}
            aria-label={`Draft reply to ${approval.inboundText}`}
            className="mb-2"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                approve.mutate(
                  { approvalId: approval.id, ...(drafts[approval.id] ? { text: drafts[approval.id] } : {}) },
                  {
                    onSuccess: () => onFeedback('Reply sent'),
                    onError: () => onFeedback('Could not send the reply. Check the channel error.'),
                  },
                )
              }
              disabled={approve.isPending}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:opacity-50"
            >
              <Check size={12} />
              Approve &amp; send
            </button>
            <button
              type="button"
              onClick={() =>
                reject.mutate(approval.id, {
                  onSuccess: () => onFeedback('Draft discarded'),
                  onError: () => onFeedback('Could not discard the draft.'),
                })
              }
              disabled={reject.isPending}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors disabled:opacity-50"
            >
              <X size={12} />
              Discard
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
