import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SecurityPolicy } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * The stored security policy (`GET`/`PUT /api/security`).
 *
 * The one settings surface that can *weaken* sign-in, which is why it has its own
 * route rather than living in the `app` settings record: `PUT /api/settings` is not
 * auth-gated, and this one is (owner/admin when auth is enforced).
 *
 * The two fields a password form needs are also published on the public
 * `AuthStatus`, so the sign-in page does not have to be an admin to hint the
 * minimum.
 */

export const securityKeys = {
  policy: ['security', 'policy'] as const,
};

/** The effective policy. */
export function useSecurityPolicy() {
  return useQuery({
    queryKey: securityKeys.policy,
    queryFn: () => api<SecurityPolicy>('/api/security'),
  });
}

/** Save a policy. The response is the stored (normalised) value, so it seeds the cache. */
export function useUpdateSecurityPolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (policy: SecurityPolicy) =>
      api<SecurityPolicy>('/api/security', { method: 'PUT', body: JSON.stringify(policy) }),
    onSuccess: (policy) => queryClient.setQueryData(securityKeys.policy, policy),
  });
}
