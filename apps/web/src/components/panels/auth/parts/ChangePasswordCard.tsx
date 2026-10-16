import { useState, type FormEvent } from 'react';
import { Loader2, KeyRound } from 'lucide-react';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { useAuthStore } from '@/stores/authStore';

/**
 * Change the signed-in user's password.
 *
 * Rendered inside the account menu's dialog rather than on a route, so the user
 * keeps their place in the app. On success the server has revoked every session
 * (including this one), so `authStore.changePassword` clears the session and the
 * auth gate sends the user to the sign-in page with an explanatory notice.
 */
export function ChangePasswordCard({ onDone }: { onDone?: () => void }) {
  const { changePassword, error } = useAuthStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    const problem = passwordProblem(newPassword);
    if (problem) {
      setLocalError(problem);
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError('The new passwords do not match');
      return;
    }
    setLocalError(null);
    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      onDone?.();
    } catch {
      // Surfaced from the store.
    } finally {
      setSubmitting(false);
    }
  };

  const message = localError ?? error;

  return (
    <form className="grid gap-3" onSubmit={submit}>
      <div className="text-[13px] text-[var(--text-2)]">
        Changing your password signs out every session, including this one — you will sign in again with the new
        password.
      </div>

      <label className="grid gap-1">
        <span className="text-xs text-[var(--text-2)]">Current password</span>
        <Input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>

      <label className="grid gap-1">
        <span className="text-xs text-[var(--text-2)]">New password</span>
        <Input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </label>

      <label className="grid gap-1">
        <span className="text-xs text-[var(--text-2)]">Confirm new password</span>
        <Input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </label>

      {message && (
        <div className="rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-2 text-[13px] text-[var(--red)]">
          {message}
        </div>
      )}

      <button
        className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
        type="submit"
        disabled={submitting}
      >
        {submitting ? <Loader2 className="animate-spin" size={14} /> : <KeyRound size={14} />}
        Update password
      </button>
    </form>
  );
}
