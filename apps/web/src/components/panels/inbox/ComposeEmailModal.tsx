import { useEffect, useMemo, useState } from 'react';
import { Clock, Send, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import type { ComposeEmailRequest, EmailAccountConfig, InboxMessage } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { AiAssist, type AiAssistOption } from '../shared/AiAssist';

interface ComposeEmailModalProps {
  isOpen: boolean;
  accounts: EmailAccountConfig[];
  defaultAccountId: string | null;
  replyTo?: InboxMessage | null;
  onClose: () => void;
  onSend: (request: ComposeEmailRequest) => Promise<{ success: boolean; error?: string }>;
  onSchedule: (accountId: string, request: ComposeEmailRequest, scheduledAt: string) => Promise<void>;
}

const EMAIL_ASSIST_OPTIONS: AiAssistOption[] = [
  { id: 'draft', label: 'Draft the email', instruction: 'Write a complete, ready-to-send email.' },
  { id: 'professional', label: 'Professional tone', instruction: 'Rewrite in a professional, polished tone.' },
  { id: 'friendly', label: 'Friendly tone', instruction: 'Rewrite in a warm, friendly tone.' },
  { id: 'shorten', label: 'Shorten', instruction: 'Make it concise without losing important information.' },
  { id: 'expand', label: 'Add detail', instruction: 'Add useful detail and make it more complete.' },
  { id: 'bullets', label: 'Turn into bullets', instruction: 'Rewrite the key points as a short bulleted list.' },
];

const splitRecipients = (value: string) =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export function ComposeEmailModal({
  isOpen,
  accounts,
  defaultAccountId,
  replyTo,
  onClose,
  onSend,
  onSchedule,
}: ComposeEmailModalProps) {
  const fallbackAccountId = defaultAccountId ?? accounts[0]?.id ?? '';
  const [accountId, setAccountId] = useState(fallbackAccountId);
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    setAccountId(fallbackAccountId);
    setTo(replyTo?.from ?? '');
    setCc('');
    setBcc('');
    setSubject(
      replyTo?.subject?.toLowerCase().startsWith('re:')
        ? replyTo.subject
        : replyTo?.subject
          ? `Re: ${replyTo.subject}`
          : '',
    );
    setBody('');
    setScheduledAt('');
    setError(null);
  }, [fallbackAccountId, isOpen, replyTo]);

  const request = useMemo<ComposeEmailRequest>(
    () => ({
      accountId,
      to: splitRecipients(to),
      cc: splitRecipients(cc),
      bcc: splitRecipients(bcc),
      subject,
      body,
      ...defined('replyToMessageId', replyTo?.id),
    }),
    [accountId, body, bcc, cc, replyTo?.id, subject, to],
  );

  if (!isOpen) return null;

  const submit = async (mode: 'send' | 'schedule') => {
    setError(null);
    if (!request.accountId) {
      setError('Choose a sending account.');
      return;
    }
    if (request.to.length === 0) {
      setError('Add at least one recipient.');
      return;
    }
    if (!request.subject.trim() && !request.body.trim()) {
      setError('Add a subject or message body.');
      return;
    }
    if (mode === 'schedule' && !scheduledAt) {
      setError('Choose a scheduled send time.');
      return;
    }

    setSending(true);
    try {
      if (mode === 'schedule') {
        await onSchedule(accountId, request, new Date(scheduledAt).toISOString());
      } else {
        const result = await onSend(request);
        if (!result.success) {
          setError(result.error || 'Send failed');
          return;
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)]">
          <div className="flex items-center justify-between p-4 border-b border-[var(--border-c)]">
            <div className="flex items-center gap-2">
              <Send size={18} />
              <Dialog.Title className="text-base font-semibold">{replyTo ? 'Reply' : 'Compose'}</Dialog.Title>
            </div>
            <Dialog.Description className="sr-only">
              Write an email and send it now or schedule it for later.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button className="p-1 hover:bg-[var(--bg-3)] rounded" title="Close">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <div className="p-4 space-y-3">
            <Field label="From">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.label || account.email}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="To">
              <Input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="name@example.com, other@example.com"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Cc">
                <Input value={cc} onChange={(e) => setCc(e.target.value)} />
              </Field>
              <Field label="Bcc">
                <Input value={bcc} onChange={(e) => setBcc(e.target.value)} />
              </Field>
            </div>
            <Field label="Subject">
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Field>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-1)]">Message</span>
                <AiAssist
                  value={body}
                  onChange={setBody}
                  context={`an email${subject ? ` with the subject "${subject}"` : ''}${replyTo ? ` replying to ${replyTo.from}` : ''}`}
                  options={EMAIL_ASSIST_OPTIONS}
                />
              </div>
              <Textarea
                className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
                rows={10}
                aria-label="Message"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
            <Field label="Schedule">
              <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </Field>
          </div>

          {error && <div className="mx-4 mb-3 p-3 rounded text-xs bg-red-900/20 text-red-400">{error}</div>}

          <div className="flex items-center justify-between p-4 border-t border-[var(--border-c)]">
            <button
              onClick={() => void submit('schedule')}
              disabled={sending || !scheduledAt}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            >
              <Clock size={12} />
              Schedule
            </button>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              >
                Cancel
              </button>
              <button
                onClick={() => void submit('send')}
                disabled={sending}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              >
                <Send size={12} />
                {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
