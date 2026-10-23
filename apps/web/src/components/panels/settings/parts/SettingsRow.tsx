import type { ReactNode } from 'react';
import { Field } from '@/components/ui/field';

/**
 * One setting: its label and explanation on the left, its control on the right.
 *
 * The mock's `.f-row`. It is `Field layout="row"` rather than bespoke markup so the control
 * keeps the label association — a row whose label is a plain `<div>` leaves the input with
 * no accessible name, which is the one thing axe's `label` rule catches that the linter
 * cannot.
 *
 * `visible` is how the search hides a row: the panel computes the matching row ids once
 * (`visibleSettingsRowIds`) and every section asks this component, rather than each section
 * re-implementing the filter.
 */
export function SettingsRow({
  id,
  label,
  description,
  visible = true,
  children,
}: {
  /** The catalogue row id — also what the search matches against. */
  id: string;
  label: string;
  description: string;
  visible?: boolean;
  children: ReactNode;
}) {
  if (!visible) return null;

  return (
    <div
      data-settings-row={id}
      className="border-b border-[var(--border-c)] py-3.5 first:pt-0 last:border-b-0 last:pb-0"
    >
      <Field layout="row" label={label} hint={description}>
        {children}
      </Field>
    </div>
  );
}

/**
 * A row that is a note rather than a setting: no control, and the description carries the
 * value (the storage section's environment footnote).
 */
export function SettingsNoteRow({
  id,
  label,
  visible = true,
  children,
}: {
  id: string;
  label: string;
  visible?: boolean;
  children: ReactNode;
}) {
  if (!visible) return null;

  return (
    <div
      data-settings-row={id}
      className="border-b border-[var(--border-c)] py-3.5 first:pt-0 last:border-b-0 last:pb-0"
    >
      <div className="text-[13.5px] font-semibold text-[var(--text-0)]">{label}</div>
      <div className="mt-1 text-xs leading-[1.6] text-[var(--text-3)]">{children}</div>
    </div>
  );
}
