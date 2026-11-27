import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { SocialAccount, SocialPost } from '@lofiaistudio/shared';
import { socialPostLimit } from '@lofiaistudio/shared';
import { Field, Input, Textarea } from '@/components/ui';
import { AiAssist, type AiAssistOption } from '@/components/panels/shared/AiAssist';
import { btnPrimary, btnSecondary } from '../shared/buttons';
import { lengthProblems } from '../../socialsPanelHelpers';
import {
  draftFromPost,
  emptyPostDraft,
  postDraftProblem,
  publishProblem,
  type PostDraft,
} from '../../socialComposerHelpers';

const SOCIAL_ASSIST_OPTIONS: AiAssistOption[] = [
  { id: 'improve', label: 'Improve the post', instruction: 'Improve clarity, flow and hook while keeping the voice.' },
  { id: 'shorten', label: 'Shorten', instruction: 'Make it shorter and punchier without losing the point.' },
  { id: 'hashtags', label: 'Add hashtags', instruction: 'Add a small set of relevant hashtags at the end.' },
  { id: 'conversational', label: 'Conversational', instruction: 'Rewrite in a conversational, social-first voice.' },
  { id: 'hook', label: 'Stronger opening', instruction: 'Rewrite the opening line so it stops the scroll.' },
  { id: 'thread', label: 'Thread outline', instruction: 'Turn this into a short numbered thread outline.' },
];

/**
 * The composer.
 *
 * **Two actions, and the difference between them is the point.** *Save* never publishes — a post with
 * a time becomes a queued one and a post without becomes a draft. *Publish now* saves first, so the
 * row and the network agree about the copy that went out.
 *
 * **Per-network limits are shown per network.** Bluesky takes 300 characters and a Reddit title takes
 * 300 while its body runs much longer, so a single counter would let a post be refused at publish time
 * on the smallest one. `lengthProblems` names the network that is over.
 */
export function SocialComposerLightbox({
  post,
  seed,
  accounts,
  busy,
  onSave,
  onPublish,
  onClose,
}: {
  /** The post being edited; absent means "write a new one". */
  post?: SocialPost;
  /** A prefill for a new post, from the feed's Reply flow. Ignored when `post` is present. */
  seed?: { accountIds: string[]; body: string; inboundId?: string };
  accounts: SocialAccount[];
  busy: boolean;
  onSave: (draft: PostDraft) => Promise<SocialPost | undefined>;
  onPublish: (draft: PostDraft) => Promise<SocialPost | undefined>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<PostDraft>(() => {
    if (post) return draftFromPost(post);
    const empty = emptyPostDraft();
    if (!seed) return empty;
    return {
      ...empty,
      body: seed.body,
      targetAccountIds: [...seed.accountIds],
      // Carried so publishing can record that the item was answered.
      ...(seed.inboundId ? { inReplyToInboundId: seed.inboundId } : {}),
    };
  });

  const saveProblem = postDraftProblem(draft);
  const publishBlocked = publishProblem(draft, accounts);
  const overLimit = lengthProblems(
    draft.body,
    accounts.filter((account) => draft.targetAccountIds.includes(account.id)),
  );

  const toggleTarget = (accountId: string) => {
    setDraft((current) => ({
      ...current,
      targetAccountIds: current.targetAccountIds.includes(accountId)
        ? current.targetAccountIds.filter((id) => id !== accountId)
        : [...current.targetAccountIds, accountId],
    }));
  };

  const save = async () => {
    if (saveProblem) return;
    if (await onSave(draft)) onClose();
  };

  const publish = async () => {
    if (publishBlocked) return;
    if (await onPublish(draft)) onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" data-testid="social-composer-overlay" />
        <Dialog.Content asChild>
          <div
            className="fixed top-1/2 left-1/2 z-[91] flex max-h-[92vh] w-[min(680px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
            data-testid="social-composer"
          >
            <header className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <Dialog.Title asChild>
                  <h2 className="truncate text-[15px] font-semibold">{post ? post.name : 'Write a post'}</h2>
                </Dialog.Title>
                <Dialog.Description className="truncate text-[11.5px] text-[var(--text-3)]">
                  Saving never publishes. A post with a time joins the queue; one without stays a draft.
                </Dialog.Description>
              </div>
              <button type="button" aria-label="Close" className={btnSecondary} onClick={onClose}>
                <X size={14} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="flex flex-col gap-3">
                <Field label="Title" hint="The post's title. Reddit uses it as the submission title.">
                  <Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                </Field>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-1)]">Body</span>
                    <AiAssist
                      value={draft.body}
                      onChange={(body) => setDraft((current) => ({ ...current, body }))}
                      context={`a social post${
                        draft.targetAccountIds.length
                          ? ` for ${accounts
                              .filter((account) => draft.targetAccountIds.includes(account.id))
                              .map((account) => account.platform)
                              .join(', ')}`
                          : ''
                      }`}
                      options={SOCIAL_ASSIST_OPTIONS}
                    />
                  </div>
                  <Textarea
                    value={draft.body}
                    onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                    placeholder="What are you telling your audience?"
                    aria-label="Body"
                    className="min-h-[120px]"
                  />
                  <span className="text-[11px] text-[var(--text-3)]">
                    {overLimit.length
                      ? `Over the limit for ${overLimit.map((problem) => problem.label).join(', ')}`
                      : 'The copy that goes out.'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                  {draft.targetAccountIds.map((accountId) => {
                    const account = accounts.find((candidate) => candidate.id === accountId);
                    if (!account) return null;
                    const limit = socialPostLimit(account.platform);
                    if (typeof limit !== 'number') return null;
                    const over = draft.body.length > limit;
                    return (
                      <span key={accountId} className={over ? 'text-[var(--red)]' : undefined}>
                        {account.name}: {draft.body.length}/{limit}
                      </span>
                    );
                  })}
                </div>

                <Field
                  label="Accounts"
                  hint="A paused account cannot publish, and one that needs a sign-in must be reconnected first."
                >
                  <div className="flex flex-col gap-1">
                    {accounts.length === 0 && (
                      <p className="text-[12px] text-[var(--text-3)]">Connect an account first.</p>
                    )}
                    {accounts.map((account) => (
                      <label key={account.id} className="flex items-center gap-2 text-[12.5px] text-[var(--text-1)]">
                        <input
                          type="checkbox"
                          checked={draft.targetAccountIds.includes(account.id)}
                          onChange={() => toggleTarget(account.id)}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {account.name} <span className="text-[var(--text-3)]">· {account.handle}</span>
                        </span>
                        {!account.enabled && <span className="text-[11px] text-[var(--amber)]">paused</span>}
                        {account.status === 'needs_reauth' && (
                          <span className="text-[11px] text-[var(--red)]">needs sign-in</span>
                        )}
                      </label>
                    ))}
                  </div>
                </Field>

                <Field label="Schedule" hint="Leave empty to keep it a draft. The queue checks every minute.">
                  <Input
                    type="datetime-local"
                    value={draft.scheduledAt}
                    onChange={(event) => setDraft({ ...draft, scheduledAt: event.target.value })}
                  />
                </Field>

                {publishBlocked && draft.body.trim() && (
                  <p className="text-[11.5px] text-[var(--text-3)]">{publishBlocked}</p>
                )}
              </div>
            </div>

            <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] px-5 py-3">
              <span className="flex-1" />
              <button type="button" className={btnSecondary} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={btnSecondary}
                onClick={() => void save()}
                disabled={busy || Boolean(saveProblem)}
                title={saveProblem ?? 'Save as a draft, or queue it when a time is set.'}
              >
                {draft.scheduledAt ? 'Schedule' : 'Save draft'}
              </button>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => void publish()}
                disabled={busy || Boolean(publishBlocked)}
                title={publishBlocked ?? 'Save it, then send it to every chosen account.'}
              >
                Publish now
              </button>
            </footer>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
