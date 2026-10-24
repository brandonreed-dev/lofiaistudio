import { FileText, Heart, Mail } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { COMMERCIAL_CONTACT } from '../licenseCatalog';

const SECONDARY =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] no-underline transition-colors hover:bg-[var(--bg-4)]';

/**
 * The panel's header: the title, and the three actions that act on the whole page.
 *
 * All three are real destinations — the licence text the server read, the support buttons
 * lower down the page, and the address commercial enquiries are answered on. The mock's
 * "+ Activate Key" is absent: there is no key to activate (`docs/license.md`).
 */
export function LicenseHeader({ onViewLicense, onSupport }: { onViewLicense: () => void; onSupport: () => void }) {
  return (
    <PageHeader
      title="License"
      subtitle="Licence terms, what this build includes, and how to support the project."
      actions={
        <>
          <a href={`mailto:${COMMERCIAL_CONTACT}`} className={SECONDARY}>
            <Mail size={14} aria-hidden="true" />
            Commercial enquiries
          </a>
          <button type="button" className={SECONDARY} onClick={onViewLicense}>
            <FileText size={14} aria-hidden="true" />
            View MIT licence
          </button>
          <button
            type="button"
            onClick={onSupport}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Heart size={14} aria-hidden="true" />
            Support the project
          </button>
        </>
      }
    />
  );
}
