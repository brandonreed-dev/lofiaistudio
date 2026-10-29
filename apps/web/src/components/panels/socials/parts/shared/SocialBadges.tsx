import { cn } from '@/lib/utils';
import { TONE_CLASS } from '../../socialsCatalog';
import type { SocialTone } from '../../types';

/**
 * The panel's two badge shapes.
 *
 * Both take a tone from `socialsCatalog`'s table rather than a className, so the status
 * word on a card and the status in the lightbox cannot be different colours — the
 * `IntegrationBadges` precedent.
 */

/** A status word: `● Connected`, `⚠ Needs sign-in`. */
export function SocialStatusBadge({ label, tone }: { label: string; tone: SocialTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2 py-0.5 text-[11px] font-semibold',
        TONE_CLASS[tone].text,
      )}
    >
      {label}
    </span>
  );
}

/**
 * The platform swatch — initials in the brand colour.
 *
 * A monogram rather than a brand logo file: the app ships no third-party marks, and an
 * `<img>` from a CDN would be an outbound request the user did not ask for (`docs/license.md`
 * makes the same point about GitHub counters).
 */
export function SocialPlatformTile({ label, colour, size = 38 }: { label: string; colour: string; size?: number }) {
  const initials = label
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(' ')
    .map((word) => word[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-xl font-bold text-white"
      style={{ background: colour, width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials || '?'}
    </span>
  );
}
