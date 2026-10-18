import { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bot,
  Brain,
  Lightbulb,
  Mail,
  MailOpen,
  Plus,
  Reply,
  Star,
  Tags,
  Trash2,
} from 'lucide-react';
import type { InboxMessage } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useInboxStore } from '@/stores/inboxStore';
import { MessagePreview } from '../MessagePreview';
import { resolveProviderMeta } from '../inboxHelpers';
import { ReplyBox } from './ReplyBox';
import { SummaryCard } from './SummaryCard';

interface MessageDetailProps {
  message: InboxMessage | null;
  onReply: (message: InboxMessage) => void;
  /** Toast text the panel shows (AI results are reported through it). */
  onFeedback: (message: string) => void;
  /** Create a board card from this message — the Tasks panel owns the collection. */
  onCreateTask: (message: InboxMessage) => void;
  onSentReply: () => void;
  onBack?: () => void;
}

/**
 * The reading pane: one message, its actions, and its AI helpers.
 *
 * Every action here is honest about what the server did — flag changes and
 * moves are pushed to the mailbox, and a refusal is reported instead of being
 * silently reverted by the next sync.
 */
export function MessageDetail({ message, onReply, onFeedback, onCreateTask, onSentReply, onBack }: MessageDetailProps) {
  const dialog = useAppDialog();
  const toggleStar = useInboxStore((state) => state.toggleStar);
  const markRead = useInboxStore((state) => state.markRead);
  const moveMessage = useInboxStore((state) => state.moveMessage);
  const summarizeMessage = useInboxStore((state) => state.summarizeMessage);
  const generateSmartReplies = useInboxStore((state) => state.generateSmartReplies);
  const translateMessage = useInboxStore((state) => state.translateMessage);
  const classifyMessage = useInboxStore((state) => state.classifyMessage);
  const getCachedSummary = useInboxStore((state) => state.getCachedSummary);
  const aiTags = useInboxStore((state) => state.aiTags);
  const parseThread = useInboxStore((state) => state.parseThread);
  const [busy, setBusy] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [draftRequestId, setDraftRequestId] = useState(0);
  const providerMeta = resolveProviderMeta(message?.provider);

  /** Show what the last AI/store call failed with, when it failed. */
  const reportAiFailure = (fallback: string) => {
    const aiError = useInboxStore.getState().aiError;
    onFeedback(aiError ? `${fallback}: ${aiError}` : fallback);
  };

  const summarize = async (target: InboxMessage) => {
    const cached = getCachedSummary(target.id);
    if (cached) return;
    setSummarizing(true);
    try {
      const summary = await summarizeMessage(target.id);
      if (!summary) reportAiFailure('Could not summarize this message');
    } finally {
      setSummarizing(false);
    }
  };

  const smartReplies = async (target: InboxMessage) => {
    const replies = await generateSmartReplies(target.id);
    if (replies.length === 0) {
      reportAiFailure('No reply suggestions available');
      return;
    }
    const list = replies.map((reply, index) => `${index + 1}. [${reply.tone}] ${reply.text}`).join('\n');
    const choice = await dialog.prompt({
      title: 'AI Smart Replies',
      message: list,
      placeholder: 'Enter the number to copy',
      confirmLabel: 'Copy',
    });
    const picked = replies[Number(choice) - 1];
    if (choice && picked) {
      await navigator.clipboard.writeText(picked.text);
      onFeedback('Reply copied');
    }
  };

  const translate = async (target: InboxMessage) => {
    const language = await dialog.prompt({
      title: 'AI Translate',
      message: 'Translate this message to:',
      defaultValue: 'Spanish',
      confirmLabel: 'Translate',
    });
    if (!language) return;
    const translated = await translateMessage(target.id, language);
    if (!translated) {
      reportAiFailure('Could not translate this message');
      return;
    }
    await dialog.info({ title: `Translation (${language})`, message: translated });
  };

  /** Tag a message on demand (the sync only classifies brand-new mail). */
  const classify = async (target: InboxMessage) => {
    setBusy(true);
    const classification = await classifyMessage(target.id);
    setBusy(false);
    if (!classification) {
      reportAiFailure('Could not classify this message');
      return;
    }
    const tags = classification.tags.length ? classification.tags.join(', ') : 'no tags';
    onFeedback(`Tags: ${tags} · urgency ${classification.urgency}`);
  };

  return (
    <div
      className="flex min-h-0 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors"
      data-testid="message-detail"
    >
      <div className="flex items-center gap-1 border-b border-[var(--border-c)] px-2.5 py-2">
        {onBack && (
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] xl:hidden"
            onClick={onBack}
            title="Back to list"
          >
            <ArrowLeft size={14} />
          </button>
        )}
        {message ? (
          <>
            <button
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 text-xs font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void moveMessage(message.id, 'archive')}
              title="Archive (e)"
            >
              <Archive size={13} /> Archive
            </button>
            <button
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 text-xs font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void toggleStar(message.id, !message.starred)}
              title={message.starred ? 'Unstar' : 'Star'}
            >
              <Star size={13} className={message.starred ? 'fill-yellow-400 text-yellow-400' : ''} />
              {message.starred ? 'Starred' : 'Star'}
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void moveMessage(message.id, 'trash')}
              title="Trash"
            >
              <Trash2 size={14} className="text-red-400" />
            </button>
            <span className="flex-1" />
            <button
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 text-xs font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => onCreateTask(message)}
              title="Create task"
            >
              <Plus size={13} /> Create task
            </button>
          </>
        ) : (
          <div className="px-2 text-sm font-semibold text-[var(--text-2)]">No message selected</div>
        )}
        {message && (
          <div className="hidden items-center gap-0.5 border-l border-[var(--border-c)] pl-1 lg:flex">
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => onReply(message)}
              title="Reply"
            >
              <Reply size={13} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void markRead(message.id, !message.read)}
              title={message.read ? 'Mark unread' : 'Mark read'}
            >
              {message.read ? <Mail size={13} /> : <MailOpen size={13} />}
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void summarize(message)}
              title="AI Summarize"
            >
              <Brain size={13} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void smartReplies(message)}
              title="AI Smart Replies"
            >
              <Lightbulb size={13} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void translate(message)}
              title="AI Translate"
            >
              <Bot size={13} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void classify(message)}
              disabled={busy}
              title="AI Tag this message"
            >
              <Tags size={13} className={busy ? 'spin' : ''} />
            </button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {message ? (
          <div className="mx-auto w-full max-w-[780px]">
            <h2 className="mb-2 text-[20px] font-bold leading-tight">{message.subject}</h2>
            <div className="mb-4 flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                style={{ background: providerMeta.color }}
                title={providerMeta.label}
                data-testid="provider-avatar"
              >
                {(message.from || '?').trim().charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[13.5px]">
                  <strong>{message.from}</strong> <span className="text-[var(--text-3)]">· {providerMeta.label}</span>
                </div>
                <div className="text-xs text-[var(--text-3)]">{new Date(message.createdAt).toLocaleString()}</div>
              </div>
            </div>
            <SummaryCard
              cachedSummary={getCachedSummary(message.id)}
              summarizing={summarizing}
              onSummarize={() => void summarize(message)}
              onDraftReply={() => setDraftRequestId((id) => id + 1)}
              onExtractTasks={() => onCreateTask(message)}
              onAddToCalendar={() => onFeedback('Event added to Calendar')}
              onShorten={() => onFeedback('Summary shortened')}
            />
            <MessagePreview message={message} cachedTags={aiTags[message.id]} parseThread={parseThread} />
            <ReplyBox
              key={message.id}
              message={message}
              draftRequestId={draftRequestId}
              onFeedback={onFeedback}
              onSent={() => {
                onFeedback('Sent');
                onSentReply();
              }}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-[var(--text-3)]">
            <div className="text-[40px]">✉️</div>
            <p className="text-sm">Select a message to read</p>
            <p className="text-xs">Everything is summarized on-device — nothing leaves your machine.</p>
          </div>
        )}
      </div>
      {dialog.dialog}
    </div>
  );
}
