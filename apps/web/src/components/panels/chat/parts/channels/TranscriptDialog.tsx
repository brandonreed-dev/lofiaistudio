import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Send, X } from 'lucide-react';
import { useChannelMessages, useSendChannelMessage } from '@/lib/queries/channels';
import { Input } from '@/components/ui/input';

interface TranscriptDialogProps {
  channelId: string;
  /** Shown in the title so it is obvious which channel is open. */
  channelName: string;
  onClose: () => void;
  onFeedback: (message: string) => void;
}

/**
 * The channel transcript: what arrived, what was sent, and when.
 *
 * It doubles as the outbound test path — a message sent here goes through the
 * same `sendMessage` call the relay uses, so a broken chat id or token shows up
 * immediately instead of at the next real reply.
 */
export function TranscriptDialog({ channelId, channelName, onClose, onFeedback }: TranscriptDialogProps) {
  const { data: messages = [], isLoading } = useChannelMessages(channelId);
  const send = useSendChannelMessage(channelId);
  const [text, setText] = useState('');

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    send.mutate(trimmed, {
      onSuccess: () => {
        setText('');
        onFeedback('Sent');
      },
      onError: () => onFeedback('Could not send. Check the channel error for the reason.'),
    });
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
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[80vh] w-[min(620px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
          <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
            <Dialog.Title className="text-sm font-semibold">Transcript · {channelName}</Dialog.Title>
            <Dialog.Description className="sr-only">
              Messages exchanged on this channel, oldest first.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close transcript"
                className="ml-auto flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {isLoading ? (
              <p className="text-center text-xs text-[var(--text-3)]">Loading…</p>
            ) : messages.length === 0 ? (
              <p className="p-6 text-center text-xs text-[var(--text-3)]">
                Nothing here yet. Message your bot in Telegram and it will appear.
              </p>
            ) : (
              messages.map((message) => (
                <div
                  key={message.id}
                  className={`mb-3 flex ${message.direction === 'out' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[80%] whitespace-pre-wrap rounded-[10px] px-3 py-2 text-[13px] ${
                      message.direction === 'out'
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-3)] text-[var(--text-1)]'
                    }`}
                  >
                    {message.content}
                    <div className="mt-1 text-[10px] opacity-70">{new Date(message.timestamp).toLocaleString()}</div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-[var(--border-c)] p-3">
            <Input
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              placeholder="Send a message from here…"
              aria-label="Message text"
            />
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim() || send.isPending}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:opacity-50"
            >
              <Send size={12} />
              Send
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
