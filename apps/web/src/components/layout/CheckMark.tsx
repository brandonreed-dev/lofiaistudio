export function CheckMark() {
  return (
    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[rgba(16,185,129,0.16)] text-[var(--green)] [&>svg]:h-3 [&>svg]:w-3">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    </span>
  );
}
