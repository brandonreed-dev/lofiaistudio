import { useState } from 'react';
import { Archive, Bot, Brain, Lightbulb, Mail, MailOpen, Reply, Star, Tags, Trash2 } from 'lucide-react';
import type { InboxMessage } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useInboxStore } from '@/stores/inboxStore';
import { MessagePreview } from '../MessagePreview';

interface MessageDetailProps {
  message: InboxMessage | null;
  onReply: (message: InboxMessage) => void;
  /** Toast text the panel shows (AI results are reported through it). */
  onFeedback: (message: string) => void;
}

/**
 * The reading pane: one message, its actions, and its AI helpers.
 *
 * Every action here is honest about what the server did — flag changes and
 * moves are pushed to the mailbox, and a refusal is reported instead of being
 * silently reverted by the next sync.
 */
export function MessageDetail({ message, onReply, onFeedback }: MessageDetailProps) {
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

  /** Show what the last AI/store call failed with, when it failed. */
  const reportAiFailure = (fallback: string) => {
    const aiError = useInboxStore.getState().aiError;
    onFeedback(aiError ? `${fallback}: ${aiError}` : fallback);
  };

  const summarize = async (target: InboxMessage) => {
    const cached = getCachedSummary(target.id);
    const summary = cached ?? (await summarizeMessage(target.id));
    if (!summary) {
      reportAiFailure('Could not summarize this message');
      return;
    }
    const sections: string[] = [];
    if (summary.bullets.length) sections.push(...summary.bullets.map((bullet) => `• ${bullet}`));
    if (summary.actionItems.length) {
      sections.push(`\nAction items:\n${summary.actionItems.map((item) => `• ${item}`).join('\n')}`);
    }
    if (summary.deadlines.length) {
      sections.push(`\nDeadlines:\n${summary.deadlines.map((item) => `• ${item}`).join('\n')}`);
    }
    await dialog.info({ title: 'AI Summary', message: sections.join('\n') || 'No summary available.' });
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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          {message ? message.subject : 'No message selected'}
        </div>
        {message && (
          <div className="flex gap-1">
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => onReply(message)}
              title="Reply"
            >
              <Reply size={14} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void markRead(message.id, !message.read)}
              title={message.read ? 'Mark unread' : 'Mark read'}
            >
              {message.read ? <Mail size={14} /> : <MailOpen size={14} />}
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void toggleStar(message.id, !message.starred)}
              title={message.starred ? 'Unstar' : 'Star'}
            >
              <Star size={14} className={message.starred ? 'text-yellow-400' : ''} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void moveMessage(message.id, 'archive')}
              title="Archive"
            >
              <Archive size={14} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void moveMessage(message.id, 'trash')}
              title="Trash"
            >
              <Trash2 size={14} className="text-red-400" />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void summarize(message)}
              title="AI Summarize"
            >
              <Brain size={14} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void smartReplies(message)}
              title="AI Smart Replies"
            >
              <Lightbulb size={14} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void translate(message)}
              title="AI Translate"
            >
              <Bot size={14} />
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void classify(message)}
              disabled={busy}
              title="AI Tag this message"
            >
              <Tags size={14} className={busy ? 'spin' : ''} />
            </button>
          </div>
        )}
      </div>
      <div className="p-4">
        {message ? (
          <MessagePreview
            message={message}
            cachedSummary={getCachedSummary(message.id)}
            cachedTags={aiTags[message.id]}
            parseThread={parseThread}
          />
        ) : (
          <div className="p-8 text-center text-[var(--text-2)]">
            <Mail size={32} className="mb-3 opacity-20" />
            <p>Select a message to preview</p>
          </div>
        )}
      </div>
      {dialog.dialog}
    </div>
  );
}
