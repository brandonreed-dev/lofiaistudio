import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { relativeTime } from '@/components/ui/feedback';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';
import type { AppNotification } from '@/stores/orchestrationUi';

const TONE_COLOUR: Record<AppNotification['tone'], string> = {
  info: 'var(--text-2)',
  success: 'var(--green)',
  warning: 'var(--amber)',
  error: 'var(--red)',
};

/**
 * The top-bar notification centre.
 *
 * It replaces the old bell that linked to Activity: that button carried an unconditional red dot
 * backed by nothing. This one lists the toasts the app actually raised (persisted in
 * `orchestrationStore`), marks them read when the menu opens, and links to the full Activity log
 * for the events behind them.
 */
export function NotificationCenter() {
  const navigate = useNavigate();
  const notifications = useOrchestrationStore((state) => state.notifications);
  const markNotificationsRead = useOrchestrationStore((state) => state.markNotificationsRead);
  const dismissNotification = useOrchestrationStore((state) => state.dismissNotification);
  const clearNotifications = useOrchestrationStore((state) => state.clearNotifications);

  const unread = notifications.filter((notification) => !notification.read).length;
  const recent = notifications.slice(0, 10);

  return (
    <DropdownMenu.Root
      onOpenChange={(open) => {
        if (open) markNotificationsRead();
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4"
          title={unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'Notifications'}
          aria-label={unread > 0 ? `Notifications — ${unread} unread` : 'Notifications'}
        >
          <Bell />
          {unread > 0 && (
            <span
              className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full border-2 border-[var(--bg-1)] bg-[var(--red)]"
              aria-hidden="true"
              data-testid="notification-dot"
            />
          )}
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-[130] w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
        >
          <DropdownMenu.Label className="flex items-center gap-2 border-b border-[var(--border-c)] px-3 py-2.5">
            <span className="text-[13px] font-semibold text-[var(--text-0)]">Notifications</span>
            <span className="text-[11px] text-[var(--text-3)]">{unread > 0 ? `${unread} new` : 'Up to date'}</span>
          </DropdownMenu.Label>

          {recent.length === 0 ? (
            <DropdownMenu.Item disabled className="px-3 py-6 text-center text-xs text-[var(--text-3)] outline-none">
              No notifications yet.
            </DropdownMenu.Item>
          ) : (
            <div className="max-h-[320px] overflow-y-auto">
              {recent.map((notification) => (
                <DropdownMenu.Item
                  key={notification.id}
                  // Dismissing is the row's action; keeping the menu open lets a reader clear
                  // several without reopening it. A nested button would be invalid inside a
                  // `menuitem`, so the trash icon is decorative.
                  onSelect={(event) => {
                    event.preventDefault();
                    dismissNotification(notification.id);
                  }}
                  className="flex cursor-pointer items-start gap-2 border-b border-[var(--border-c)] px-3 py-2.5 outline-none last:border-b-0 hover:bg-[var(--bg-3)] focus:bg-[var(--bg-3)]"
                >
                  <span
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: TONE_COLOUR[notification.tone] }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] leading-snug text-[var(--text-0)]">{notification.message}</p>
                    <span className="text-[11px] text-[var(--text-3)]">{relativeTime(notification.createdAt)}</span>
                  </div>
                  <Trash2 size={11} className="mt-1 shrink-0 text-[var(--text-3)]" aria-hidden="true" />
                </DropdownMenu.Item>
              ))}
            </div>
          )}

          {notifications.length > 0 && (
            <DropdownMenu.Item
              onSelect={(event) => {
                event.preventDefault();
                clearNotifications();
              }}
              className="flex cursor-pointer items-center gap-1.5 border-t border-[var(--border-c)] px-3 py-2 text-[12px] font-semibold text-[var(--text-2)] outline-none hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] focus:bg-[var(--bg-3)]"
            >
              <Trash2 size={12} /> Clear notifications
            </DropdownMenu.Item>
          )}

          <DropdownMenu.Item
            onSelect={() => navigate(pathForView('activity'))}
            className="flex cursor-pointer items-center gap-1.5 border-t border-[var(--border-c)] px-3 py-2 text-[12px] font-semibold text-[var(--accent)] outline-none hover:bg-[var(--bg-3)] focus:bg-[var(--bg-3)]"
          >
            <CheckCheck size={12} /> View the activity log
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
