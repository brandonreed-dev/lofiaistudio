/**
 * The panel's shared class strings.
 *
 * The repo styles buttons with Tailwind class strings rather than the shadcn `Button`
 * variant matrix (which uses a different token set). Four constants, one per visual role —
 * the `servers/parts/shared/buttons.ts` arrangement, kept per panel so a change here cannot
 * alter another panel's look.
 */

/** A secondary action: Manage, Cancel, Test. */
export const btnSecondary =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50';

/** The one primary action on a surface. */
export const btnPrimary =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50';

/** A borderless icon or text button. */
export const btnGhost =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] disabled:cursor-not-allowed disabled:opacity-50';

/** A destructive action: Disconnect, Delete. */
export const btnDanger =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--red)] bg-transparent px-3 text-[13px] font-semibold text-[var(--red)] transition-colors hover:bg-[var(--red)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50';

/** The card shell every tile and section uses. */
export const card = 'rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors';
