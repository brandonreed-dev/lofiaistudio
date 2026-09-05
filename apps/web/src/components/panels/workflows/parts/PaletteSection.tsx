import type { ReactNode } from 'react';

export function PaletteSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div style={{ fontSize: 10.5, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', padding: '8px 4px 4px' }}>{title}</div>
      {children}
    </>
  );
}