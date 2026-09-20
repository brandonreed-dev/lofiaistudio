import type { ReactNode } from 'react';

/** Reusable form-field primitive: label + control stacked vertically. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>{label}</label>
      {children}
      {hint && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{hint}</span>}
    </div>
  );
}

/** Reusable sub-tab primitive used by panels to switch between views. */
export function SubTab({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return <button className={`orch-subtab${active ? ' active' : ''}`} onClick={onClick}>{children}</button>;
}
