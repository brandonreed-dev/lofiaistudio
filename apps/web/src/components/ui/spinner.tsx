export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <div
      className="rounded-full border-2 border-[var(--border-c)] border-t-[var(--accent)]"
      style={{ width: size, height: size, animation: 'spin 0.8s linear infinite' }}
      role="status"
      aria-label="Loading"
    />
  );
}
