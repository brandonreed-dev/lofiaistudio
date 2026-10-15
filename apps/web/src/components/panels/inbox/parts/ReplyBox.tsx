import { useEffect, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import type { InboxMessage, SmartReplyOption } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { Select, Textarea } from '@/components/ui/input';

interface ReplyBoxProps {
  message: InboxMessage;
  /** External draft requests (the SummaryCard "Draft reply" chip). */
  draftRequestId: number;
  onFeedback: (message: string) => void;
  onSent: () => void;
}

const TONES = ['Friendly', 'Concise', 'Formal'] as const;
type Tone = (typeof TONES)[number];

/**
 * The mock tone picker selects which of the 3 smart replies to use. The
 * reply API returns one reply per tone, so this is a pure client-side pick —
 * no server `WritingStyle` round-trip needed.
 */
const pickReplyForTone = (tone: Tone, replies: SmartReplyOption[]): SmartReplyOption | undefined => {
  const want = tone === 'Formal' ? 'professional' : tone === 'Concise' ? 'concise' : 'friendly';
  return replies.find((reply) => reply.tone === want) ?? replies[0];
};

/**
 * The inline quick-reply box from the mock: textarea + Send / Draft with AI /
 * tone picker. Full compose stays in `ComposeEmailModal`; this is the fast
 * path for answering the open message.
 *
 * Draft state is owned here (colocated per the panel pattern); the parent keys
 * this component by message id, so switching messages remounts it and a draft
 * never leaks from one message to the next.
 */
export function ReplyBox({ message, draftRequestId, onFeedback, onSent }: ReplyBoxProps) {
  const sendEmail = useInboxStore((state) => state.sendEmail);
  const generateSmartReplies = useInboxStore((state) => state.generateSmartReplies);
  const [draft, setDraft] = useState('');
  const [tone, setTone] = useState<Tone>('Friendly');
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);

  const reportAiFailure = (fallback: string) => {
    const aiError = useInboxStore.getState().aiError;
    onFeedback(aiError ? `${fallback}: ${aiError}` : fallback);
  };

  const draftWithAi = async () => {
    setDrafting(true);
    try {
      const replies = await generateSmartReplies(message.id);
      const picked = pickReplyForTone(tone, replies);
      if (!picked) {
        reportAiFailure('No reply suggestions available');
        return;
      }
      // The mock typewrites the draft; here the full text lands at once and
      // the tone picker selects which of the 3 smart replies to use.
      setDraft(picked.text);
      onFeedback(`Drafted locally · ${tone}`);
    } finally {
      setDrafting(false);
    }
  };

  // The SummaryCard chip triggers the same draft flow.
  useEffect(() => {
    if (draftRequestId === 0) return;
    void draftWithAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftRequestId]);

  const send = async () => {
    const body = draft.trim();
    if (!body) {
      onFeedback('Write a reply first — or draft one with AI.');
      return;
    }
    setSending(true);
    try {
      const result = await sendEmail({
        accountId: message.accountId,
        to: [message.from],
        subject: message.subject?.toLowerCase().startsWith('re:')
          ? (message.subject ?? '')
          : `Re: ${message.subject ?? ''}`,
        body,
        replyToMessageId: message.id,
      });
      if (!result.success) {
        onFeedback(result.error ?? 'Send failed');
        return;
      }
      setDraft('');
      onSent();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-6 overflow-hidden rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={`Reply to ${message.from}… or click “Draft reply” and let your local model start it.`}
        rows={4}
        className="resize-y border-0 bg-transparent"
        aria-label={`Reply to ${message.from}`}
        data-testid="reply-draft"
      />
      <div className="flex items-center gap-2 border-t border-[var(--border-c)] px-2.5 py-2">
        <button
          onClick={() => void send()}
          disabled={sending}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:opacity-50"
        >
          <Send size={12} />
          {sending ? 'Sending…' : 'Send'}
        </button>
        <button
          onClick={() => void draftWithAi()}
          disabled={drafting}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-xs font-semibold text-[var(--text-0)] transition-colors disabled:opacity-50"
        >
          <Sparkles size={12} />
          {drafting ? 'Drafting…' : '✦ Draft with AI'}
        </button>
        <Select
          value={tone}
          onChange={(e) => setTone(e.target.value as Tone)}
          aria-label="Reply tone"
          className="ml-auto w-auto"
        >
          {TONES.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
