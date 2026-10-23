import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Carries a `Field`'s control id down to the control inside it.
 *
 * `Field` renders the label as a *sibling* of the control, so without an
 * `htmlFor`/`id` pair the two are not associated and a screen reader announces
 * the input with no name. Passing the id down by context means migrating a
 * panel is just "use `Input` instead of `<input>`" — no call site has to thread
 * an id by hand.
 *
 * Note `eslint-plugin-jsx-a11y` does **not** catch this shape: its
 * `label-has-associated-control` rule reports nothing for
 * `<label>{label}</label>{children}`. Only axe's `label` rule sees it, which is
 * why the runtime half of the a11y tooling exists.
 */
const FieldIdContext = createContext<string | undefined>(undefined);

/**
 * The id a control should render, given its own `id` prop.
 *
 * **Inside a `Field` the context id wins**, even over the control's own `id`.
 * That is deliberate: `Field` owns the `<label htmlFor>`, so if the control
 * chose a different id the label would point at nothing — an orphaned label,
 * which is a worse failure than silently ignoring a prop. A caller that needs a
 * specific id passes `htmlFor` to the `Field` as well, and then both agree.
 *
 * Outside a `Field` the control's own `id` is used unchanged.
 */
export function useFieldId(explicitId?: string): string | undefined {
  const contextId = useContext(FieldIdContext);
  return contextId ?? explicitId;
}

/**
 * Reusable form-field primitive: label + control stacked vertically.
 *
 * The generated id is stable across renders (`useId`) and is shared with the
 * control through {@link FieldIdContext}. Pass `htmlFor` only when the control
 * needs a specific id of its own.
 *
 * `layout="row"` puts the label block and the control on one line — the settings-page
 * shape, where each setting is a row with its explanation beside the control. In that
 * layout the `hint` renders under the **label** rather than under the control, because
 * that is where a row's explanation belongs; the association (and therefore the
 * accessible name) is unchanged, since the label still points at the control's id.
 */
export function Field({
  label,
  hint,
  htmlFor,
  layout = 'stack',
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  layout?: 'stack' | 'row';
  children: ReactNode;
}) {
  const generatedId = useId();
  const id = htmlFor ?? generatedId;

  if (layout === 'row') {
    return (
      <div className="flex items-start justify-between gap-5">
        <div className="flex max-w-[65%] flex-col gap-0.5">
          <label className="text-[13.5px] font-semibold text-[var(--text-0)]" htmlFor={id}>
            {label}
          </label>
          {hint && <span className="text-xs text-[var(--text-3)]">{hint}</span>}
        </div>
        <FieldIdContext.Provider value={id}>
          <div className="flex shrink-0 items-center gap-2.5">{children}</div>
        </FieldIdContext.Provider>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-semibold text-[var(--text-1)]" htmlFor={id}>
        {label}
      </label>
      <FieldIdContext.Provider value={id}>{children}</FieldIdContext.Provider>
      {hint && <span className="text-[11px] text-[var(--text-3)]">{hint}</span>}
    </div>
  );
}

/** Reusable sub-tab primitive used by panels to switch between views. */
export function SubTab({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      className={cn(
        '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]',
        active ? 'border-[var(--accent)] text-[var(--text-0)]' : 'border-transparent',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
