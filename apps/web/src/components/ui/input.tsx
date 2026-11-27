import { forwardRef, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { useFieldId } from './field';

/**
 * Form control primitives.
 *
 * These exist because the app had none. Without an `Input`/`Select`/`Textarea`
 * to reach for, the same control styling was copy-pasted: the identical
 * `className` string appeared **206 times across 39 files**, and every copy
 * carried a bare `outline-none` with no replacement — which is why keyboard
 * focus was invisible on essentially every input in the app.
 *
 * The focus treatment mirrors `Button`, which was the one control that already
 * did this correctly (`focus-visible:ring-2 focus-visible:ring-ring`), and the
 * ring tokens are defined for both themes in `index.css`.
 *
 * Deliberately *not* built on `cva`, unlike `Button`: that earns its keep where
 * there are real variants (Button has variant × size). Inputs have none — the
 * observed variation is caller-specific width, `font-mono` and textarea height,
 * all of which are ordinary Tailwind overrides that `cn()` (tailwind-merge)
 * resolves correctly. Wrapping them in a variant matrix would be ceremony.
 */

/** Matches `Button`'s focus treatment so the two are visually consistent. */
const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background';

const DISABLED = 'disabled:cursor-not-allowed disabled:opacity-50';

/** The dominant control styling, minus the focus/disabled states. */
const CONTROL_BASE =
  'w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] transition-colors';

/**
 * Single-line text input. Inside a `Field` it picks up the field's label
 * association automatically (see `useFieldId`), so a screen reader announces
 * the label without the call site threading an id.
 */
export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(function Input(
  { className, id, ...props },
  ref,
) {
  const fieldId = useFieldId(id);
  return (
    <input
      ref={ref}
      id={fieldId}
      className={cn(CONTROL_BASE, 'placeholder:text-[var(--text-3)]', FOCUS_RING, DISABLED, className)}
      {...props}
    />
  );
});

/** Multi-line text input. Height and resize behaviour are caller overrides. */
export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(function Textarea(
  { className, id, ...props },
  ref,
) {
  const fieldId = useFieldId(id);
  return (
    <textarea
      ref={ref}
      id={fieldId}
      className={cn(
        'min-h-10 w-full resize-none rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2',
        'text-[13.5px] leading-[1.5] text-[var(--text-1)] transition-colors',
        'placeholder:text-[var(--text-3)]',
        FOCUS_RING,
        DISABLED,
        className,
      )}
      {...props}
    />
  );
});

/** Native select. Kept native so it inherits platform keyboard behaviour. */
export const Select = forwardRef<HTMLSelectElement, ComponentProps<'select'>>(function Select(
  { className, id, ...props },
  ref,
) {
  const fieldId = useFieldId(id);
  // A native select centres its own text, so vertical padding is what makes an
  // `h-8` caller clip the label (Agents' "Sort:", the Skills filters, Servers'
  // "Built-in"). `h-9 py-0` is the default; a caller that sets `h-8` keeps `py-0`
  // and therefore still fits.
  return (
    <select
      ref={ref}
      id={fieldId}
      className={cn(CONTROL_BASE, 'h-9 py-0', FOCUS_RING, DISABLED, className)}
      {...props}
    />
  );
});
