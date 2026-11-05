import { useMemo } from 'react';
import { useInboxStore } from '@/stores/inboxStore';
import { useProjectScope } from '../../shared/useProjectScope';

/**
 * The mailboxes the current scope allows, and the lookup the message lists filter by.
 *
 * **The mailbox is the unit of attribution in this panel**: a message carries no project of its own, it
 * inherits its account's. So this one filter narrows the rail, the list, the detail pane's selection and
 * the keybindings' set of reachable messages — and it does so from one place, because four copies of the
 * rule would eventually disagree.
 *
 * `hasScope` and `label` are what an empty state needs to say *why* it is empty: "no mailboxes in
 * {project}" is a different sentence from "no mailboxes connected", and only one of them is a problem.
 */
export function useScopedAccounts() {
  const emailAccounts = useInboxStore((state) => state.emailAccounts);
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  return useMemo(() => {
    const accounts = emailAccounts.filter((account) => isVisible(account));
    return {
      accounts,
      ids: new Set(accounts.map((account) => account.id)),
      hasScope: Boolean(effectiveScopeId),
      label,
      /** True when the scope — not an empty install — is what hid every mailbox. */
      hiddenByScope: Boolean(effectiveScopeId) && emailAccounts.length > 0 && accounts.length === 0,
    };
  }, [emailAccounts, isVisible, effectiveScopeId, label]);
}
