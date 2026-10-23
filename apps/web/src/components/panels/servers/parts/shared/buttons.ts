/**
 * The panel's button and chip classes.
 *
 * The repo styles buttons with Tailwind class strings rather than the shadcn `Button`
 * variant matrix (which uses a different token set), and a panel with a card, a menu, a
 * banner, a lightbox and a dialog would otherwise repeat the same 200-character string in
 * five places — the drift the `Input` primitive was created to stop. Four constants, one
 * per visual role.
 */

/** A secondary action: Reconnect, Auto-discover, Test, Logs. */
export const btnSecondary =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50';

/** The one primary action on a surface. */
export const btnPrimary =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50';

/** A borderless icon or text button. */
export const btnGhost =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] disabled:cursor-not-allowed disabled:opacity-50';

/** A pill: a filter, a tag or a status word. */
export const chip =
  'inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1 text-[12.5px] text-[var(--text-2)] transition-colors';

/** The card shell every row and section uses. */
export const card = 'rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors';
