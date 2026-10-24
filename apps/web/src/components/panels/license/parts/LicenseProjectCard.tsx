import type { LicenseFacts } from '@lofiaistudio/shared';
import { ExternalLink } from 'lucide-react';
import { COMMERCIAL_CONTACT, REPOSITORY_URL } from '../licenseCatalog';
import { LicenseCard } from './LicenseCard';
import { LicenseDetail, LicenseDetailsList, LicenseNote } from './LicenseRow';

/** The one link style the card uses, so two links cannot look like two different things. */
const LINK =
  'inline-flex h-7 w-fit items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] no-underline transition-colors hover:bg-[var(--bg-4)]';

/**
 * Where the project lives, and how to reach it.
 *
 * The mock fills this card with GitHub stars, forks, a contributor count and a sponsorship
 * goal. **None of those can be shown here**: every one would need the app to call GitHub, and
 * the whole point of this build is that it does not phone home. The footnote says so, so a
 * reader who expected the numbers knows they are missing by design rather than by accident.
 */
export function LicenseProjectCard({ facts }: { facts: LicenseFacts }) {
  return (
    <LicenseCard id="project" title="Community & governance" badge={facts.name}>
      <LicenseDetailsList>
        <LicenseDetail label="Repository" hint="The source, the issues and the release notes.">
          <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className={LINK}>
            <ExternalLink size={12} aria-hidden="true" />
            View on GitHub
          </a>
        </LicenseDetail>

        <LicenseDetail label="Homepage" hint="Read from the manifest, or not reported.">
          {facts.homepageUrl ? (
            <a href={facts.homepageUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
              <ExternalLink size={12} aria-hidden="true" />
              {facts.homepageUrl.replace(/^https?:\/\//, '')}
            </a>
          ) : (
            '—'
          )}
        </LicenseDetail>

        <LicenseDetail label="Commercial enquiries" hint="Answered directly, by a person.">
          <a href={`mailto:${COMMERCIAL_CONTACT}`} className={LINK}>
            {COMMERCIAL_CONTACT}
          </a>
        </LicenseDetail>
      </LicenseDetailsList>

      <LicenseNote>
        No stars, forks or contributor counts here: reading them would mean this app calling GitHub, and it makes no
        outbound request you did not configure or ask for.
      </LicenseNote>
    </LicenseCard>
  );
}
