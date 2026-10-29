import { useCallback, useState } from 'react';
import type { SocialPost } from '@lofiaistudio/shared';
import { createSocialPost, deleteSocialPost, publishSocialPost, updateSocialPost } from '@/lib/queries/social';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { composerPayload, type PostDraft } from '../socialComposerHelpers';

/**
 * The composer's one write surface.
 *
 * Called once at the root and handed to the lightbox and the queue's row actions, so *save*,
 * *publish* and *delete* all report through the same path — the `useSocialActions` split, for the
 * queue. The draft itself is colocated in the lightbox that owns it.
 */
export interface SocialComposer {
  busy: boolean;
  /** Save the draft. A time makes it a queued post; no time leaves it a draft. Never publishes. */
  save: (draft: PostDraft) => Promise<SocialPost | undefined>;
  /** Save, then publish what was saved — so the row and the network agree about the copy. */
  publish: (draft: PostDraft) => Promise<SocialPost | undefined>;
  /** Publish an existing row, reporting the outcome it actually got. */
  publishExisting: (post: SocialPost) => Promise<SocialPost | undefined>;
  remove: (post: SocialPost) => Promise<void>;
}

export function useSocialComposer(): SocialComposer {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);

  const save = useCallback(
    async (draft: PostDraft) => {
      setBusy(true);
      try {
        const payload = composerPayload(draft);
        const post = draft.id ? await updateSocialPost(draft.id, payload) : await createSocialPost(payload);
        pushToast(post.status === 'scheduled' ? `${post.name} scheduled` : `${post.name} saved as a draft`);
        return post;
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not save the post');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  /**
   * Publish an existing row.
   *
   * The toast reads the **outcome**, never an assumption: `partial` and `failed` are real answers and
   * a cheery "published" would contradict the row the user is looking at.
   */
  const publishExisting = useCallback(
    async (post: SocialPost) => {
      setBusy(true);
      try {
        const published = await publishSocialPost(post.id);
        pushToast(publishMessage(published));
        return published;
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not publish the post');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  /**
   * Save the draft, then publish what was saved.
   *
   * Saving first is deliberate: the row and the network then agree about the copy that went out, and
   * a post that reaches Bluesky is in the queue whether or not the user closes the panel.
   */
  const publish = useCallback(
    async (draft: PostDraft) => {
      const saved = await save(draft);
      if (!saved) return undefined;
      return publishExisting(saved);
    },
    [publishExisting, save],
  );

  const remove = useCallback(
    async (post: SocialPost) => {
      setBusy(true);
      try {
        await deleteSocialPost(post.id);
        pushToast(`${post.name} deleted`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not delete the post');
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  return { busy, save, publish, publishExisting, remove };
}

/** The sentence a publish outcome deserves. */
function publishMessage(post: SocialPost): string {
  const total = post.results.length;
  const ok = post.results.filter((result) => result.status === 'published').length;
  if (post.status === 'published') return `${post.name} published to ${total} target${total === 1 ? '' : 's'}`;
  if (post.status === 'partial') return `${post.name}: ${ok} of ${total} targets accepted it`;
  return `${post.name} was not published — see the row for why`;
}
