import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The Dashboard card shell: title row, optional action, and a min-width-safe
 * body. Every section uses it so the border/padding/heading rhythm is one rule,
 * not twelve copies.
 */
export function DashboardCard({
  title,
  icon,
  action,
  className,
  bodyClassName,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string | undefined;
  bodyClassName?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 [&>svg]:text-[var(--text-2)]">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        {action}
      </div>
      <div className={bodyClassName ?? 'p-4'}>{children}</div>
    </section>
  );
}
