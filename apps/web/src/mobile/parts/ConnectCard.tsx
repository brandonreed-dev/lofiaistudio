import { useState, type FormEvent } from 'react';
import { Loader2, PlugZap, RefreshCw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { clearAuthToken, setAuthToken } from '@/lib/authToken';
import { queryClient } from '@/lib/queryClient';
import { setStudioOrigin } from '@/lib/studioOrigin';
import { AuthCard } from '@/components/panels/auth/parts/AuthCard';
import { connectProblem, connectSummary, tokenProblem } from '../connectHelpers';
import { probeStudio, type StudioProbe } from '../probe';

const PRIMARY =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The first screen of the packaged app: point it at a Studio.
 *
 * Nothing is stored until a Studio has answered and confirmed it has an account. The
 * screen's copy states the two facts a user cannot discover from a spinner: the Studio has
 * to be running in LAN mode, and it has to have an account (the transport gate accepts a
 * session or a paired `lofi_` token, never the launcher's per-launch secret).
 */
export function ConnectCard({ onConnected }: { onConnected: () => void }) {
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const [probe, setProbe] = useState<StudioProbe | null>(null);
  const [busy, setBusy] = useState<'test' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetProbe = () => {
    setProbe(null);
    setError(null);
  };

  const test = async (): Promise<StudioProbe | null> => {
    const tokenIssue = tokenProblem(token);
    if (tokenIssue) {
      setError(tokenIssue);
      setProbe(null);
      return null;
    }

    setBusy('test');
    setError(null);
    try {
      const result = await probeStudio(address, token);
      setProbe(result);
      setError(connectProblem(result));
      return result;
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    const tokenIssue = tokenProblem(token);
    if (tokenIssue) {
      setError(tokenIssue);
      return;
    }

    setBusy('connect');
    setError(null);
    try {
      const result = await probeStudio(address, token);
      setProbe(result);
      const problem = connectProblem(result);
      if (problem) {
        setError(problem);
        return;
      }

      const trimmed = token.trim();
      setStudioOrigin(result.origin);
      // A blank field means "sign in"; any credential from a previous Studio must not be
      // carried into this one.
      if (trimmed) setAuthToken(trimmed);
      else clearAuthToken();
      queryClient.clear();
      window.location.hash = trimmed ? '#/dashboard' : '#/login';
      onConnected();
    } finally {
      setBusy(null);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void connect();
  };

  const summary = connectSummary(probe);

  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[var(--bg-0)] p-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-[400px]">
        <h1 className="sr-only">Connect to your Studio</h1>
        <AuthCard
          title="Connect to your Studio"
          subtitle="LoFi AI Studio runs on your computer. This app is the client."
        >
          <form className="grid gap-3 p-6" onSubmit={onSubmit}>
            <Field label="Studio address" hint="Shown in Settings → Mobile access, e.g. http://192.168.1.20:3001">
              <Input
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value);
                  resetProbe();
                }}
                placeholder="http://192.168.1.20:3001"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                autoFocus
                required
              />
            </Field>

            <Field
              label="Device token (optional)"
              hint="Pair this device in Settings → Mobile access and paste the lofi_ token. Leave blank to sign in with your account instead."
            >
              <Input
                type="password"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  resetProbe();
                }}
                placeholder="lofi_…"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
              />
            </Field>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-2 text-[13px] leading-[1.5] text-[var(--red)]"
              >
                {error}
              </div>
            )}

            {!error && summary && (
              <div
                role="status"
                className="rounded-md border border-[rgba(16,185,129,0.25)] bg-[rgba(16,185,129,0.1)] px-2.5 py-2 text-[13px] leading-[1.5] text-[var(--green)]"
              >
                {summary}
              </div>
            )}

            {!error && !summary && busy && (
              <div role="status" className="flex items-center gap-2 text-[12.5px] text-[var(--text-2)]">
                <Loader2 className="animate-spin" size={14} /> {busy === 'test' ? 'Testing…' : 'Connecting…'}
              </div>
            )}

            <div className="mt-1 grid grid-cols-2 gap-2">
              <button type="button" className={SECONDARY} onClick={() => void test()} disabled={busy !== null}>
                {busy === 'test' ? <Loader2 className="animate-spin" size={14} /> : <RefreshCw size={14} />}
                Test
              </button>
              <button type="submit" className={PRIMARY} disabled={busy !== null}>
                {busy === 'connect' ? <Loader2 className="animate-spin" size={14} /> : <PlugZap size={14} />}
                Connect
              </button>
            </div>

            <details className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-[12px] leading-[1.6] text-[var(--text-2)]">
              <summary className="cursor-pointer font-semibold text-[var(--text-0)]">Before you connect</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Start the Studio with LOFIAISTUDIO_LAN=1 on the computer.</li>
                <li>Make sure the Studio has an account — pairing and sign-in both need one.</li>
                <li>Copy the address from Settings → Mobile access, on the same network.</li>
              </ol>
              <p className="mt-2 text-[11.5px] text-[var(--text-3)]">
                The LAN link is plain HTTP. Only use it on a network you trust; for anything else, put the Studio behind
                Tailscale or WireGuard and use that address.
              </p>
            </details>
          </form>
        </AuthCard>
      </div>
    </main>
  );
}
