import { cn } from '@/lib/utils';

/**
 * The panel toggle switch.
 *
 * The knob and track classes were copy-pasted wherever a boolean setting needed
 * a toggle (the chat params drawer's memory switch is the oldest copy); this is
 * that markup as one primitive, with the accessible role the copies were missing
 * in places. `role="switch"` + `aria-checked` is what makes it announce as a
 * switch rather than an unlabelled button.
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name — the visible label usually sits beside the switch. */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-[19px] w-[34px] shrink-0 cursor-pointer rounded-[10px] border-none p-0 transition-colors',
        "after:absolute after:top-0.5 after:h-[15px] after:w-[15px] after:rounded-full after:bg-white after:content-['']",
        checked ? 'bg-[var(--accent)] after:left-[17px]' : 'bg-[var(--bg-4)] after:left-0.5',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    />
  );
}
