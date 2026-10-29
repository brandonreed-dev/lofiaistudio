import { useCallback, useState } from 'react';
import type { SocialAccount, SocialAccountTestResult } from '@lofiaistudio/shared';
import {
  authorizeX as authorizeXRequest,
  completeX as completeXRequest,
  connectSocialAccount,
  removeSocialAccount,
  testSocialAccount,
  updateSocialAccount,
} from '@/lib/queries/social';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The panel's **one write surface**.
 *
 * Called once at the root and handed down, so the header, the card and the lightbox share
 * one path for connect / test / toggle / remove — and the error handling exists once
 * rather than in three components that would each report it differently. This is the
 * `useServerActions` / `useIntegrationActions` split: *row* actions live here, the *form's*
 * own state stays in the lightbox that owns it.
 *
 * Every mutation reports through the toast layer and resolves to `undefined` on failure,
 * so a caller never needs its own try/catch just to avoid an unhandled rejection.
 */
export interface SocialActions {
  /** A write is in flight — the card's switch and the header's button disable. */
  busy: boolean;
  /** Connect an account. The server verifies first, so a refusal toasts and resolves `undefined`. */
  connect: (input: Record<string, unknown>) => Promise<SocialAccount | undefined>;
  /** Prove a draft's credentials without storing anything. Never toasts: the result belongs inline. */
  test: (input: Record<string, unknown>) => Promise<SocialAccountTestResult>;
  /** The card's switch: a real write to a stored field. */
  setEnabled: (account: SocialAccount, enabled: boolean) => Promise<void>;
  /** Patch an account's label, handle or a replacement secret. */
  update: (account: SocialAccount, patch: Record<string, unknown>) => Promise<SocialAccount | undefined>;
  /** Disconnect, with the confirmation the caller obtains. */
  remove: (account: SocialAccount) => Promise<void>;
  /** X, step one: the authorisation URL and the opaque handle the second step needs. */
  authorizeX: (input: {
    clientId: string;
    clientSecret: string;
  }) => Promise<{ url: string; pending: string } | undefined>;
  /** X, step two: trade the PIN for a token pair. The server verifies, then stores the account. */
  completeX: (input: { pending: string; pin: string; name?: string }) => Promise<SocialAccount | undefined>;
}

export function useSocialActions(): SocialActions {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);

  const connect = useCallback(
    async (input: Record<string, unknown>) => {
      setBusy(true);
      try {
        const account = await connectSocialAccount(input);
        pushToast(`${account.name} connected`);
        return account;
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not connect the account');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  // Deliberately without a busy flag: the dialog shows its own spinner, and a shared one
  // would disable the form a user is still editing.
  const test = useCallback(async (input: Record<string, unknown>) => testSocialAccount(input), []);

  const setEnabled = useCallback(
    async (account: SocialAccount, enabled: boolean) => {
      setBusy(true);
      try {
        await updateSocialAccount(account.id, { enabled });
        pushToast(`${account.name} ${enabled ? 'enabled' : 'disabled'}`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not save the account');
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  const update = useCallback(
    async (account: SocialAccount, patch: Record<string, unknown>) => {
      setBusy(true);
      try {
        const updated = await updateSocialAccount(account.id, patch);
        pushToast(`${updated.name} saved`);
        return updated;
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not save the account');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  const remove = useCallback(
    async (account: SocialAccount) => {
      setBusy(true);
      try {
        await removeSocialAccount(account.id);
        pushToast(`${account.name} disconnected`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not remove the account');
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  /**
   * The two X steps, on the same busy flag as everything else.
   *
   * Step one resolves `undefined` when X refuses the app credentials, so the dialog can show the
   * platform's own sentence instead of opening a URL that will not work.
   */
  const authorizeX = useCallback(
    async (input: { clientId: string; clientSecret: string }) => {
      setBusy(true);
      try {
        return await authorizeXRequest(input);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'X refused the app credentials');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  const completeX = useCallback(
    async (input: { pending: string; pin: string; name?: string }) => {
      setBusy(true);
      try {
        const account = await completeXRequest(input);
        pushToast(`${account.name} connected`);
        return account;
      } catch (error) {
        // A wrong PIN arrives here as the platform's own 401 wording.
        pushToast(error instanceof Error ? error.message : 'X did not accept that PIN');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  return { busy, connect, test, setEnabled, update, remove, authorizeX, completeX };
}
