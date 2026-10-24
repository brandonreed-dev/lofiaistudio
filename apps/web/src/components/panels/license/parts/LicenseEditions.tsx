import type { RefObject } from 'react';
import { Check, Mail } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COMMERCIAL_CONTACT, COMMERCIAL_EDITION, COMMUNITY_EDITION, SUPPORT_CHANNELS } from '../licenseCatalog';
import { LicenseCard } from './LicenseCard';
import { LicenseNote } from './LicenseRow';
import { LicenseChip } from './shared/LicenseBadges';

/**
 * The two edition cards.
 *
 * The community card is the one that is **true of this build** — it carries the current-edition
 * chip and the support buttons. The commercial card describes an arrangement rather than a
 * product, so it offers an email and says plainly that there is nothing to activate.
 *
 * `supportRef` is the target of the header's *Support the project* action: the buttons live
 * here because this is the card that explains why they exist, and the root owns the ref so the
 * header can reach them without the two parts knowing about each other.
 */
export function LicenseEditions({ supportRef }: { supportRef: RefObject<HTMLDivElement> }) {
  return (
    <div className="mb-5 grid items-start gap-5 lg:grid-cols-2">
      <LicenseCard id="community" title={COMMUNITY_EDITION.label} badge="Current edition" badgeTone="ok">
        <p className="text-[13px] leading-[1.6] text-[var(--text-2)]">{COMMUNITY_EDITION.tagline}</p>

        <ul className="mt-3.5 flex flex-col gap-2">
          {COMMUNITY_EDITION.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-[13px] leading-[1.6]">
              <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--green)]" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 border-t border-[var(--border-c)] pt-3.5">
          <div className="mb-2.5 text-xs font-semibold tracking-[0.06em] text-[var(--text-3)] uppercase">
            Support ongoing development
          </div>
          <div
            ref={supportRef}
            id="license-support"
            tabIndex={-1}
            className="grid gap-2.5 sm:grid-cols-3"
            aria-label="Ways to support the project"
          >
            {SUPPORT_CHANNELS.map((channel) => (
              <div key={channel.id} className="flex min-w-0 flex-col gap-1">
                <a
                  href={channel.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[13px] font-semibold no-underline transition-colors',
                    channel.tone,
                  )}
                >
                  {channel.label}
                </a>
                <span className="text-[11px] leading-[1.4] text-[var(--text-3)]">{channel.description}</span>
              </div>
            ))}
          </div>
        </div>
      </LicenseCard>

      <LicenseCard id="commercial" title={COMMERCIAL_EDITION.label} badge="By arrangement">
        <p className="text-[13px] leading-[1.6] text-[var(--text-2)]">{COMMERCIAL_EDITION.tagline}</p>

        <ul className="mt-3.5 flex flex-col gap-2">
          {COMMERCIAL_EDITION.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-[13px] leading-[1.6]">
              <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>

        <a
          href={`mailto:${COMMERCIAL_CONTACT}`}
          className="mt-4 inline-flex h-8 w-fit items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white no-underline shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
        >
          <Mail size={14} aria-hidden="true" />
          {COMMERCIAL_CONTACT}
        </a>

        <LicenseNote>
          Local accounts and the role matrix already exist in this build; single sign-on is not implemented, so it is
          not offered here as a feature.
        </LicenseNote>
      </LicenseCard>
    </div>
  );
}
