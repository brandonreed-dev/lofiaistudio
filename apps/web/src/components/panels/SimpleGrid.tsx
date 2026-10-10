import React from 'react';

export function SimpleGrid({
  items,
}: {
  items: { id: string; title: string; body: string; meta: string; icon: React.ReactNode }[];
}) {
  return (
    <div className="grid grid-cols-3 gap-3.5">
      {items.map((item) => (
        <div
          className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors"
          key={item.id}
        >
          <div className="flex gap-3 p-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
              {item.icon}
            </div>
            <div>
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">{item.title}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">{item.body}</div>
              <div className="mt-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                  {item.meta}
                </span>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
