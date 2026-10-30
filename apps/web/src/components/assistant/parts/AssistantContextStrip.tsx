import { Cloud, Eye, Lock, MapPin } from 'lucide-react';
import type { AssistantPageContext } from '../pageContext';

/**
 * The context strip: which page you are on, what the assistant knows about it, and where the request
 * goes.
 *
 * Three honest controls, all of them real:
 *
 * - the pill is a **toggle** (`aria-pressed`) that decides whether the page sentence goes with the
 *   next prompt — off means the prompt carries nothing, which is a behaviour change rather than a
 *   visual one;
 * - the eye opens the **disclosure**, a `<details>` element so it is keyboard reachable and needs no
 *   focus trap, listing the page, the measured summary and the reads behind it;
 * - the right-hand caption is **derived** from the selected provider, so a cloud model is named
 *   instead of repeating a "local only" claim that would be false.
 */
export function AssistantContextStrip({
  context,
  enabled,
  onToggle,
  localOnly,
  providerLabel,
}: {
  context: AssistantPageContext;
  enabled: boolean;
  onToggle: () => void;
  localOnly: boolean;
  providerLabel: string | null;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-[var(--border-c)] bg-[var(--bg-0)] px-3 py-1.5 text-[11.5px] text-[var(--text-2)]">
      <span className="shrink-0 text-[var(--text-3)]">Context</span>

      <button
        type="button"
        aria-pressed={enabled}
        onClick={onToggle}
        title={
          enabled
            ? 'Page context is on — click to stop sending it'
            : 'Page context is off — click to include the page with your next message'
        }
        className={`flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 transition-colors ${
          enabled
            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
            : 'border-[var(--border-c)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
        }`}
      >
        <MapPin size={11} className="shrink-0" />
        <span className="truncate font-semibold">{context.label}</span>
        {context.summary && <span className="truncate opacity-80">· {context.summary}</span>}
      </button>

      <details className="relative shrink-0">
        <summary className="flex h-5 w-5 cursor-pointer list-none items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]">
          <Eye size={12} />
          <span className="sr-only">What the assistant can see</span>
        </summary>
        <div className="absolute left-0 z-30 mt-1 w-[270px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-2.5 shadow-[var(--shadow-lg)]">
          <p className="mb-1 text-[12px] font-semibold text-[var(--text-0)]">What the assistant can see</p>
          <ul className="list-disc space-y-0.5 pl-4 text-[11.5px]">
            <li>
              The page you are on: <strong>{context.label}</strong>
            </li>
            {context.summary ? (
              <li>
                On that page: {context.summary}
                <span className="text-[var(--text-3)]"> ({context.sources.join(', ')})</span>
              </li>
            ) : (
              <li>Nothing measured on this page yet — the assistant is told to ask, not assume</li>
            )}
            <li>Any documents you attach to a message</li>
          </ul>
          <p className="mt-1.5 text-[11px] text-[var(--text-3)]">
            {enabled
              ? 'Sent with your next message only. Nothing else from the page is read.'
              : 'Page context is off — only your message and anything you attach is sent.'}
          </p>
        </div>
      </details>

      <span className="ml-auto flex shrink-0 items-center gap-1 text-[10.5px] text-[var(--text-3)]">
        {localOnly ? (
          <>
            <Lock size={10} /> Local only
          </>
        ) : (
          <>
            <Cloud size={10} /> Sent to {providerLabel ?? 'the selected provider'}
          </>
        )}
      </span>
    </div>
  );
}
