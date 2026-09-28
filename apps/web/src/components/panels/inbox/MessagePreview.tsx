import { useEffect, useState } from 'react';
import { Download, FileText, Calendar, Brain } from 'lucide-react';
import type { InboxMessage, EmailAISummary, EmailClassification, EmailThreadTurn } from '@lofiaistudio/shared';
import { parseEmailThread } from '@/lib/emailThreadParser';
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
    <div style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--text-1)' }}>
      {/* Header: from / to */}
      <div style={{ color: 'var(--text-3)', marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid var(--border-c)' }}>
        <div><strong>{message.from}</strong></div>
        {message.to && <div>To: {message.to}</div>}
        {message.cc && <div>Cc: {message.cc}</div>}
        <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>{new Date(message.createdAt).toLocaleString()}</div>
      </div>

      {/* AI Tags display */}
      {cachedTags && (
        <div style={{ marginBottom: 12 }}>
          {cachedTags.tags.map((tag: string) => (
            <span key={tag} className="orch-chip blue" style={{ fontSize: 10, height: '18px', padding: '0 6px', marginRight: 4 }}>{tag}</span>
          ))}
          {cachedTags.urgency === 'high' && <span className="orch-chip red" style={{ fontSize: 10, height: '18px', padding: '0 6px' }}>Urgent</span>}
          {cachedTags.spam && <span className="orch-chip orange" style={{ fontSize: 10, height: '18px', padding: '0 6px' }}>Spam</span>}
        </div>
      )}

      {/* AI Summary card */}
      {cachedSummary && (
        <div className="orch-card" style={{ padding: '8px 12px', marginBottom: 12, background: 'var(--surface-2)' }}>
          <div style={{ fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Brain size={12} /> AI Summary
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
            {cachedSummary.bullets.map((b, i) => <li key={i}>{b}</li>)}
          </ul>
          {cachedSummary.actionItems.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <strong>Action items:</strong>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                {cachedSummary.actionItems.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
          )}
          {cachedSummary.deadlines.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <strong>Deadlines:</strong>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                {cachedSummary.deadlines.map((d, i) => <li key={i}>{d}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Attachments */}
      {message.attachments && message.attachments.length > 0 && (
        <div style={{ marginBottom: 12, padding: 8, background: 'var(--surface-2)', borderRadius: 4 }}>
          <div style={{ fontWeight: 600, marginBottom: 6, fontSize: 11, color: 'var(--text-3)' }}>Attachments ({message.attachments.length})</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {message.attachments.map((att, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: 6, background: 'var(--surface-3)', borderRadius: 4 }}>
                <FileText size={12} />
                <span>{att.filename || 'attachment_' + i}</span>
                <span style={{ fontSize: 10, color: 'var(--text-3)' }}>{Math.round(att.size / 1024)}KB</span>
                <button
                  onClick={() => void handleDownloadAttachment(i, att.filename || `attachment_${i}`)}
                  disabled={downloading === i}
                  className="orch-btn xs ghost"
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
        <div style={{ marginBottom: 12 }}>
          <button
            className="orch-btn xs ghost"
            onClick={() => setShowThread(!showThread)}
            title="Show conversation thread"
          >
            <Calendar size={12} /> {showThread ? 'Hide thread' : 'Show thread'}
          </button>
        </div>
      )}

      {/* Thread view or single body */}
      {showThread && threadTurns ? (
        <div style={{ marginBottom: 12 }}>
          {threadTurns.map((turn, i) => (
            <div key={i} style={{ marginLeft: turn.level * 20, marginBottom: 12, opacity: turn.level > 0 ? 0.7 : 1 }}>
              {turn.meta && (
                <div style={{ fontSize: 10, color: 'var(--text-3)', marginBottom: 4 }}>{turn.meta}</div>
              )}
              <div
                style={{ fontSize: 13, lineHeight: 1.6 }}
                dangerouslySetInnerHTML={{
                  __html: message.bodyHtml ? sanitizeHtml(turn.bodyHtml || turn.bodyText) : plainTextToHtml(turn.bodyText),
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
