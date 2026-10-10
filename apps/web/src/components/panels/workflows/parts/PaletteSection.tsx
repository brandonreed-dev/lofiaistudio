import type { ReactNode } from 'react';

export function PaletteSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="px-1 pb-1 pt-2 text-[10.5px] font-bold uppercase text-[var(--text-3)]">{title}</div>
      {children}
    </>
  );
}
