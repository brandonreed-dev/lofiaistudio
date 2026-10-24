import type { LicenseFacts } from '@lofiaistudio/shared';
import { FileText } from 'lucide-react';
import { ATTRIBUTION_NOTE, NOT_IMPLEMENTED_NOTE } from '../licenseCatalog';
import { hasLicenseText, licensePathLabel } from '../licenseHelpers';
import { LicenseCard } from './LicenseCard';
import { LicenseDetail, LicenseDetailsList, LicenseNote } from './LicenseRow';
import { LicenseChip } from './shared/LicenseBadges';

/**
 * What the build can prove about its own licence.
 *
 * Every value here is either read from the files (`spdx`, the holder, the path) or a property
 * of the licence itself (MIT is perpetual). The mock's version of this card shows a **serial
 * key**, an **issue date** and an **offline `.lic` verification box**; none of those has
 * anything behind it, so they are absent and the note says why in one line.
 */
export function LicenseDetailsCard({ facts, onView }: { facts: LicenseFacts; onView: () => void }) {
  return (
    <LicenseCard id="credentials" title="Licence details" badge={facts.spdx} badgeTone="accent">
      <LicenseDetailsList>
        <LicenseDetail label="Licence" hint="The SPDX identifier the manifest declares.">
          <LicenseChip tone="accent">{facts.spdx}</LicenseChip>
        </LicenseDetail>

        <LicenseDetail label="Copyright holder" hint="Read from the opening line of the LICENSE file.">
          {facts.copyrightHolder ?? '—'}
        </LicenseDetail>

        <LicenseDetail label="Term" hint="MIT grants these rights without an expiry date.">
          Perpetual
        </LicenseDetail>

        <LicenseDetail label="Licence file" hint="Where the server read the text from.">
          <code
            className="inline-block max-w-[280px] truncate align-bottom text-[12px] text-[var(--text-2)]"
            title={licensePathLabel(facts)}
          >
            {licensePathLabel(facts)}
          </code>
        </LicenseDetail>

        <LicenseDetail label="Third-party notices" hint={ATTRIBUTION_NOTE}>
          {hasLicenseText(facts) ? 'Listed in the same file' : '—'}
        </LicenseDetail>
      </LicenseDetailsList>

      <LicenseNote>{NOT_IMPLEMENTED_NOTE}</LicenseNote>

      <button
        type="button"
        onClick={onView}
        className="mt-3.5 inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
      >
        <FileText size={14} aria-hidden="true" />
        View the full text
      </button>
    </LicenseCard>
  );
}
