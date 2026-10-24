import { useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLicenseView } from './hooks/useLicenseView';
import { licenseKpis } from './licenseHelpers';
import { LicenseHeader } from './parts/LicenseHeader';
import { LicenseKpiRow } from './parts/LicenseKpiRow';
import { LicenseEditions } from './parts/LicenseEditions';
import { LicenseDetailsCard } from './parts/LicenseDetailsCard';
import { LicenseProjectCard } from './parts/LicenseProjectCard';
import { LicenseTextDialog } from './parts/dialogs/LicenseTextDialog';

/**
 * The License panel.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the open-dialog flag is the only
 * state, and the support buttons' scroll target is the only ref. There is no store and no
 * hotkey hook, and both omissions are decisions rather than oversights — nothing here crosses a
 * component boundary, and the one overlay that needs Escape owns it itself.
 *
 * **What is real, and what is not.** Every figure is a fact the build can prove: the licence
 * and its text (read from the repository root by the server), the manifest's version, the fact
 * that there is one edition and no key, and the fact that the app sends no telemetry. The
 * design this replaced offered a licence key, a `.lic` upload, a plan switcher, a sponsorship
 * goal and GitHub counters; none of them has anything behind it, so they are absent and
 * `docs/license.md` records why.
 */
export function LicensePanel() {
  const { facts, reported, loading } = useLicenseView();
  const [showText, setShowText] = useState(false);
  const supportRef = useRef<HTMLDivElement>(null);

  /**
   * Bring the support buttons into view.
   *
   * The scroll is a convenience; the `focus()` is the part that matters, because it is what
   * moves a keyboard user to the buttons the header action promised. `preventScroll` keeps the
   * two from fighting.
   */
  const focusSupport = () => {
    const node = supportRef.current;
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.focus({ preventScroll: true });
  };

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      <LicenseHeader onViewLicense={() => setShowText(true)} onSupport={focusSupport} />

      <LicenseKpiRow kpis={licenseKpis(facts)} />

      {!reported && !loading && (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-[10px] border border-[rgba(245,158,11,0.25)] bg-[rgba(245,158,11,0.12)] px-3.5 py-2.5 text-[13px] text-[var(--amber)]"
        >
          <AlertTriangle size={14} aria-hidden="true" />
          The server could not report this build&rsquo;s licence, so the version, the copyright line and the licence
          text are not shown. The licence itself is still {facts.spdx}.
        </p>
      )}

      <LicenseEditions supportRef={supportRef} />

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <LicenseDetailsCard facts={facts} onView={() => setShowText(true)} />
        <LicenseProjectCard facts={facts} />
      </div>

      {showText && <LicenseTextDialog facts={facts} onClose={() => setShowText(false)} />}
    </div>
  );
}
