import { useEffect, useState } from 'react';
import { Download, FileText, Calendar, Brain } from 'lucide-react';
import type { InboxMessage, EmailAISummary, EmailClassification, EmailThreadTurn } from '@lofiaistudio/shared';
import { parseEmailThread } from '@lofiaistudio/shared';
import { downloadAttachment } from '@/lib/emailAttachments';
import { plainTextToHtml, sanitizeHtml } from '@/lib/htmlSanitizer';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

interface MessagePreviewProps {
  message: InboxMessage;
  cachedSummary: EmailAISummary | null;
  cachedTags: EmailClassification | undefined;
  parseThread: (messageId: string) => Promise<EmailThreadTurn[]>;
}

export function MessagePreview({ message, cachedSummary, cachedTags, parseThread }: MessagePreviewProps) {
  const [threadTurns, setThreadTurns] = useState<EmailThreadTurn[] | null>(null);
  const pushToast = useOrchestrationStore((state) => state.pushToast);

  const [showThread, setShowThread] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);

  useEffect(() => {
    if (!showThread) return;

    let cancelled = false;
    parseThread(message.id)
      .catch(() => parseEmailThread(message.bodyHtml || message.body || '', !!message.bodyHtml))
      .then((turns) => {
        if (!cancelled) setThreadTurns(turns);
      });

    return () => {
      cancelled = true;
    };
  }, [showThread, message.id, message.bodyHtml, message.body, parseThread]);

  /**
   * Attachments are streamed from the mailbox on demand, so this is also where
   * "the file is gone from the server" surfaces.
   */
  const handleDownloadAttachment = async (index: number, filename: string) => {
    setDownloading(index);
    const result = await downloadAttachment(message.id, index, filename);
    setDownloading(null);
    if (result.ok) pushToast(`Downloaded ${filename}`);
    else pushToast(result.error ?? 'Could not download the attachment');
  };

  return (
    <div className="text-[13px] leading-[1.6] text-[var(--text-1)]">
      {/* Header: from / to */}
      <div className="mb-2 border-b border-[var(--border-c)] pb-2 text-[var(--text-3)]">
        <div>
          <strong>{message.from}</strong>
        </div>
        {message.to && <div>To: {message.to}</div>}
        {message.cc && <div>Cc: {message.cc}</div>}
        <div className="mt-1 text-[11px] text-[var(--text-3)]">{new Date(message.createdAt).toLocaleString()}</div>
      </div>

      {/* AI Tags display */}
      {cachedTags && (
        <div className="mb-3">
          {cachedTags.tags.map((tag: string) => (
            <span
              key={tag}
              className="inline-flex h-[18px] items-center gap-[5px] rounded-xl border px-1.5 text-[10px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] mr-1"
            >
              {tag}
            </span>
          ))}
          {cachedTags.urgency === 'high' && (
            <span className="inline-flex h-[18px] items-center gap-[5px] rounded-xl border px-1.5 text-[10px] font-semibold border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]">
              Urgent
            </span>
          )}
          {cachedTags.spam && (
            <span className="inline-flex h-[18px] items-center gap-[5px] rounded-xl border px-1.5 text-[10px] font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]">
              Spam
            </span>
          )}
        </div>
      )}

      {/* AI Summary card */}
      {cachedSummary && (
        <div className="mb-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--surface-2)] px-3 py-2 transition-colors">
          <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
            <Brain size={12} /> AI Summary
          </div>
          <ul className="m-0 pl-[18px] text-xs">
            {cachedSummary.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
          {cachedSummary.actionItems.length > 0 && (
            <div className="mt-1.5">
              <strong>Action items:</strong>
              <ul className="m-0 pl-[18px] text-xs">
                {cachedSummary.actionItems.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          {cachedSummary.deadlines.length > 0 && (
            <div className="mt-1.5">
              <strong>Deadlines:</strong>
              <ul className="m-0 pl-[18px] text-xs">
                {cachedSummary.deadlines.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Attachments */}
      {message.attachments && message.attachments.length > 0 && (
        <div className="mb-3 rounded bg-[var(--surface-2)] p-2">
          <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-3)]">
            Attachments ({message.attachments.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {message.attachments.map((att, i) => (
              <div key={i} className="flex items-center gap-1.5 rounded bg-[var(--surface-3)] p-1.5">
                <FileText size={12} />
                <span>{att.filename || 'attachment_' + i}</span>
                <span className="text-[10px] text-[var(--text-3)]">{Math.round(att.size / 1024)}KB</span>
                <button
                  onClick={() => void handleDownloadAttachment(i, att.filename || `attachment_${i}`)}
                  disabled={downloading === i}
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  title={downloading === i ? 'Downloading…' : `Download ${att.filename || 'attachment'}`}
                >
                  <Download size={10} className={downloading === i ? 'spin' : ''} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Thread toggle */}
      {message.threadId && (
        <div className="mb-3">
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={() => setShowThread(!showThread)}
            title="Show conversation thread"
          >
            <Calendar size={12} /> {showThread ? 'Hide thread' : 'Show thread'}
          </button>
        </div>
      )}

      {/* Thread view or single body */}
      {showThread && threadTurns ? (
        <div className="mb-3">
          {threadTurns.map((turn, i) => (
            <div key={i} className="mb-3" style={{ marginLeft: turn.level * 20, opacity: turn.level > 0 ? 0.7 : 1 }}>
              {turn.meta && <div className="mb-1 text-[10px] text-[var(--text-3)]">{turn.meta}</div>}
              <div
                className="text-[13px] leading-[1.6]"
                dangerouslySetInnerHTML={{
                  __html: message.bodyHtml
                    ? sanitizeHtml(turn.bodyHtml || turn.bodyText)
                    : plainTextToHtml(turn.bodyText),
                }}
              />
            </div>
          ))}
        </div>
      ) : message.bodyHtml ? (
        <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(message.bodyHtml) }} />
      ) : (
        <div className="whitespace-pre-wrap">{message.body || message.snippet || 'No content available.'}</div>
      )}
    </div>
  );
}
