import type { ReactNode } from 'react';

/**
 * The read-only "label: value" list.
 *
 * A real `<dl>`, not a grid of `<label>`s: these rows have no control, and a `<label>` that
 * points at nothing is a worse lie than no label at all. The hint sits under the label, where a
 * reader looks for it, and the value under that.
 */
export function LicenseDetailsList({ children }: { children: ReactNode }) {
  return <dl className="mt-1">{children}</dl>;
}

/** One fact: its name, why it is what it is, and the value itself. */
export function LicenseDetail({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="border-b border-[var(--border-c)] py-3 first:pt-0 last:border-b-0 last:pb-0">
      <dt className="text-[13.5px] font-semibold text-[var(--text-0)]">{label}</dt>
      <dd className="mt-0.5">
        <span className="block text-xs leading-[1.6] text-[var(--text-3)]">{hint}</span>
        <span className="mt-0.5 block break-words text-[13px] text-[var(--text-0)]">{children}</span>
      </dd>
    </div>
  );
}

/**
 * A footnote inside a card.
 *
 * Used for the things the panel deliberately does *not* do. Saying so in the panel matters more
 * here than in most panels: the design this replaced offered a licence key and a `.lic` upload,
 * so a reader arrives expecting them.
 */
export function LicenseNote({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-[10px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] px-3.5 py-2.5 text-xs leading-[1.6] text-[var(--text-3)]">
      {children}
    </p>
  );
}
