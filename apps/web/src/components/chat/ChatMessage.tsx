import { useMemo, useState, useRef } from 'react';
import { Copy, Download, Edit2, Check, FileText, X, Reply, Code2, RefreshCw, GitBranch } from 'lucide-react';
import type { ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { VoiceOutput } from './VoiceOutput';
import { MarkdownRenderer } from '../panels/chat/MarkdownRenderer';
import { Avatar } from '@/components/ui/avatar';
import { ToolCallIndicator } from '@/components/ui/tool-call-indicator';
import { MessageTags } from './MessageTags';
import { ChatMediaGallery } from './ChatMediaGallery';
import { extractChatMedia } from './chatMedia';
import { ChoiceCard } from './ChoiceCard';
import { extractChoices } from './chatChoices';
import { splitThinking } from './chatThinking';
import { ThinkingBlock } from './ThinkingBlock';
import { formatTime } from '@/lib/format';
import { extractCodeBlocks } from './chatHelpers';
import { Textarea } from '@/components/ui/input';

interface ChatMessageProps {
  message: ChatMessageType;
  isGenerating: boolean;
  streamingContent: string;
  onReply?: (messageId: string) => void;
  onEdit?: (messageId: string, newContent: string) => void;
  onDelete?: (messageId: string) => void;
  onAddTag?: (messageId: string, tag: string) => void;
  onRemoveTag?: (messageId: string, tag: string) => void;
  /** Answer a multiple-choice question by sending the chosen label as the next turn. */
  onChoose?: (messageId: string, choice: string) => void;
  /** Re-run generation from this message (drops everything after it). */
  onRetry?: (messageId: string) => void;
  /** Fork the conversation from this message into a new chat. */
  onBranch?: (messageId: string) => void;
  isLast?: boolean;
  ttsModelId?: string | null;
  /**
   * Whether the tool-call trace renders under an assistant message.
   *
   * Default on: a reply that used a skill *did* use it, so the trace is the honest default. The
   * assistant dock's ⋯ menu is the one place that turns it off, for people who find it noisy.
   */
  showToolCalls?: boolean;
}

export function ChatMessage({
  message,
  isGenerating,
  streamingContent,
  onReply,
  onEdit,
  onDelete,
  onAddTag,
  onRemoveTag,
  onChoose,
  onRetry,
  onBranch,
  isLast,
  ttsModelId,
  showToolCalls = true,
}: ChatMessageProps) {
  const [showActions, setShowActions] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.content);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const copyToClipboard = (text: string) => navigator.clipboard.writeText(text);
  const downloadAsFile = (content: string) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `response-${message.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveEdit = () => {
    if (editText.trim() && onEdit) {
      onEdit(message.id, editText.trim());
    }
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setEditText(message.content);
    setIsEditing(false);
  };

  const displayContent =
    message.role === 'assistant' && isLast && isGenerating && !message.content ? streamingContent : message.content;
  const thinking = useMemo(() => splitThinking(displayContent || ''), [displayContent]);
  const parsedChoices = useMemo(() => extractChoices(thinking.answer), [thinking.answer]);
  const media = useMemo(() => extractChatMedia(parsedChoices.content), [parsedChoices.content]);

  const isUser = message.role === 'user';
  const isAssistant = message.role === 'assistant';

  return (
    <div
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
      className="relative flex items-start gap-2.5"
      style={{ flexDirection: isUser ? 'row-reverse' : 'row' }}
    >
      {/* Avatar */}
      <Avatar
        {...defined('imageUrl', message.agentAvatarUrl)}
        label={message.agentName?.[0]?.toUpperCase() || (isUser ? 'U' : 'AI')}
        {...defined('backgroundColor', message.agentColor || (isUser ? 'var(--accent)' : undefined))}
        size={28}
        title={message.agentName || (isUser ? 'You' : 'AI')}
      />

      {/* Message Bubble */}
      <div className="min-w-0 max-w-[80%]">
        {/* Agent name label */}
        {message.agentName && (
          <div
            className="mb-0.5 text-[11px] font-semibold"
            style={{
              color: message.agentColor || 'var(--text-2)',
              marginLeft: isUser ? 'auto' : 2,
              textAlign: isUser ? 'right' : 'left',
            }}
          >
            {message.agentName}
          </div>
        )}

        {/* Reply indicator */}
        {message.replyToId && (
          <div className="mb-0.5 border-l-2 border-[var(--border-c)] pl-2 text-[10px] text-[var(--text-3)]">
            Replying to a message
          </div>
        )}

        {/* Bubble */}
        <div
          className="relative rounded-[10px] px-3.5 py-2.5 text-[13.5px] leading-[1.5] transition-shadow hover:shadow-[0_1px_6px_rgba(0,0,0,0.2)]"
          style={{ background: isUser ? 'var(--accent)' : 'var(--bg-3)', color: 'var(--text-1)' }}
        >
          {isEditing ? (
            <div className="flex flex-col gap-1.5">
              <Textarea
                ref={editRef}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                className="min-h-[60px] resize-y rounded-md px-2 py-1.5 text-[13px]"
                autoFocus
              />
              <div className="flex justify-end gap-1">
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={handleCancelEdit}
                >
                  <X size={12} />
                  Cancel
                </button>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                  onClick={handleSaveEdit}
                >
                  <Check size={12} />
                  Save
                </button>
              </div>
            </div>
          ) : (
            <>
              {(thinking.thinking || thinking.open) && (
                <ThinkingBlock thinking={thinking.thinking} streaming={isAssistant && isGenerating} />
              )}
              <MarkdownRenderer content={parsedChoices.content} streaming={isAssistant && isGenerating} />
              <ChatMediaGallery items={media} />
              <ChoiceCard
                choices={parsedChoices.choices}
                {...defined('onChoose', onChoose ? (choice: string) => onChoose(message.id, choice) : undefined)}
              />

              {/* Referenced paths: what the server read, not a second copy of the files. */}
              {message.references && message.references.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {message.references.map((reference) => (
                    <span
                      key={`${reference.sourceId}:${reference.relativePath}`}
                      title={`${reference.sourceId}/${reference.relativePath}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-1.5 py-px text-[11px] text-[var(--text-2)]"
                    >
                      <FileText size={10} />
                      {reference.relativePath}
                    </span>
                  ))}
                </div>
              )}

              {/* Edited indicator */}
              {message.edited && <span className="ml-1 text-[10px] text-[var(--text-3)]">(edited)</span>}

              {/* Tool calls */}
              {isAssistant && message.toolCalls && showToolCalls && <ToolCallIndicator toolCalls={message.toolCalls} />}

              {/* Tags */}
              <MessageTags
                {...defined('tags', message.tags)}
                {...defined('onAdd', onAddTag ? (tag: string) => onAddTag(message.id, tag) : undefined)}
                {...defined('onRemove', onRemoveTag ? (tag: string) => onRemoveTag(message.id, tag) : undefined)}
              />
            </>
          )}
        </div>

        {/* Timestamp + Actions */}
        <div
          className="mt-0.5 flex h-5 items-center gap-1.5 px-1 text-[10px] text-[var(--text-3)]"
          style={{ justifyContent: isUser ? 'flex-end' : 'flex-start' }}
        >
          <span>{formatTime(message.timestamp)}</span>
          {showActions && !isEditing && (
            <div className="ml-1 flex gap-0.5">
              <button
                className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                title="Copy"
                onClick={() => copyToClipboard(thinking.answer || message.content)}
              >
                <Copy size={10} />
              </button>
              {onRetry && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Retry"
                  onClick={() => onRetry(message.id)}
                >
                  <RefreshCw size={10} />
                </button>
              )}
              {onBranch && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Branch"
                  onClick={() => onBranch(message.id)}
                >
                  <GitBranch size={10} />
                </button>
              )}
              {!isUser && extractCodeBlocks(message.content).length > 0 && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Copy code blocks"
                  onClick={() => {
                    const blocks = extractCodeBlocks(message.content);
                    const allCode = blocks.map((b) => b.code).join('\n\n');
                    copyToClipboard(allCode);
                  }}
                >
                  <Code2 size={10} />
                </button>
              )}
              <button
                className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                title="Download"
                onClick={() => downloadAsFile(message.content)}
              >
                <Download size={10} />
              </button>
              {isUser && onEdit && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Edit"
                  onClick={() => {
                    setEditText(message.content);
                    setIsEditing(true);
                  }}
                >
                  <Edit2 size={10} />
                </button>
              )}
              {isAssistant && ttsModelId && <VoiceOutput text={thinking.answer} ttsModelId={ttsModelId} />}
              {onReply && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Reply"
                  onClick={() => onReply(message.id)}
                >
                  <Reply size={10} />
                </button>
              )}
              {onDelete && (
                <button
                  className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  title="Delete"
                  onClick={() => onDelete(message.id)}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
