import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useMatches } from 'react-router-dom';
import { Bot, Menu, Moon, Plus, Search, Sun } from 'lucide-react';
import { VIEW_LABELS, type View } from '@/stores';
import { useConnectRuntimes } from '@/lib/queries/runtimes';
import { useAuthStore } from '@/stores/authStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useAssistantStore } from '@/stores/assistantStore';
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import { cn } from '@/lib/utils';

// The dock pulls the chat renderer and composer; load it when it is opened, not on first paint.
const AssistantDock = lazy(() =>
  import('@/components/assistant/AssistantDock').then((m) => ({ default: m.AssistantDock })),
);
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { CommandPalette } from './CommandPalette';
import { QuickDrawer } from './QuickDrawer';
import { CheckMark } from './CheckMark';
import { AccountMenu } from './AccountMenu';
import { NAV, breadcrumbGroupFor } from './navigation';
import { useNavBadges } from './hooks/useNavBadges';
import { usePendingApprovals } from './hooks/usePendingApprovals';
import { useThemeSync } from './hooks/useThemeSync';
import { NotificationCenter } from './NotificationCenter';
import { pathForView } from '@/routes/routePaths';
import { Input } from '@/components/ui/input';

function PanelLoading() {
  return <div className="p-6 text-[var(--text-2)]">Loading...</div>;
}

export function Layout() {
  const location = useLocation();
  const { mutate: connectRuntimes } = useConnectRuntimes();
  const { user } = useAuthStore();
  const { setCommandOpen, toasts, dismissToast, openDrawer } = useOrchestrationStore();
  const { open: assistantOpen, setOpen: setAssistantOpen, toggle: toggleAssistant } = useAssistantStore();
  // The assistant trigger's badge: channel drafts waiting for a human, from the same hook the Chat
  // nav badge reads. It replaces the notification bell's old dot, which was red unconditionally.
  const assistantBadge = usePendingApprovals();
  // Every sidebar counter (Agents/Workflows/Skills/Tasks/Jobs/Chat/Projects/
  // Servers/Models) comes from one hook so the shell stays a thin orchestrator.
  const badges = useNavBadges();
  const [collapsed, setCollapsed] = useState(false);
  /**
   * The drawer, for viewports too narrow for a sidebar.
   *
   * Before this existed the narrow layout translated the sidebar off-canvas and the only
   * toggle flipped `collapsed` — a desktop-only grid column — so **nothing on a phone could
   * reach navigation at all** (the first thing the mobile work had to fix). `isNarrow` is
   * tracked rather than guessed in CSS because the same button has to do two different jobs.
   */
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);

  // First sign-in on this browser: show the tour once. The flag is per account, so a second
  // user on the same machine still gets the introduction.
  useEffect(() => {
    if (!user) {
      setShowOnboarding(false);
      return;
    }
    try {
      setShowOnboarding(localStorage.getItem(`localai-onboarded:${user.id}`) !== '1');
    } catch {
      setShowOnboarding(false);
    }
  }, [user]);

  const finishOnboarding = () => {
    if (user) {
      try {
        localStorage.setItem(`localai-onboarded:${user.id}`, '1');
      } catch {
        // A storage failure must not keep the modal open forever.
      }
    }
    setShowOnboarding(false);
  };
  // Hydrates the stored theme once and persists the header toggle to `/api/settings`.
  const { theme, toggleTheme } = useThemeSync();

  // Hydrate the runtime cache once when the app shell mounts. The sidebar's
  // Servers counter, the Models pill and the Projects health popover all read
  // this query, so it must be populated up front rather than lazily on each
  // panel's first visit.
  useEffect(() => {
    void connectRuntimes();
  }, [connectRuntimes]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (theme === 'dark') {
        root.classList.add('dark');
      } else if (theme === 'light') {
        root.classList.remove('dark');
      } else {
        // system
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (prefersDark) root.classList.add('dark');
        else root.classList.remove('dark');
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => apply();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 700px)');
    const apply = () => setIsNarrow(narrow.matches);
    apply();
    narrow.addEventListener('change', apply);
    return () => narrow.removeEventListener('change', apply);
  }, []);

  // A drawer that survives navigation covers the panel it just opened.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(true);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
        event.preventDefault();
        setCollapsed((value) => !value);
      }
      // The assistant's own shortcut. It is the mockup's Ctrl+J and it toggles the dock from
      // anywhere, including from inside a panel's text field.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        toggleAssistant();
      }
      if (event.key === 'Escape') {
        setCommandOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandOpen, toggleAssistant]);

  // Active view is derived from the matched route (see routes/router.tsx handles).
  const matches = useMatches();
  const activeHandle = matches[matches.length - 1]?.handle as { view: View } | undefined;
  const breadcrumbGroup = activeHandle ? breadcrumbGroupFor(activeHandle.view) : '';
  const activeViewLabel = activeHandle ? VIEW_LABELS[activeHandle.view] : '';
  // Admin surfaces (accounts/roles/orgs) are hidden for non-admin roles once auth is set up.
  const isAdmin = user ? user.role === 'owner' || user.role === 'admin' : true;
  const ADMIN_VIEWS = new Set<View>(['users', 'roles', 'organizations']);
  const navGroups = NAV.map((group) =>
    isAdmin ? group : { ...group, items: group.items.filter((item) => !ADMIN_VIEWS.has(item.view)) },
  ).filter((group) => group.items.length > 0);

  return (
    <div
      className={cn(
        "grid [grid-template-rows:calc(56px+env(safe-area-inset-top))_1fr] bg-[var(--bg-0)] text-[var(--text-0)] [grid-template-areas:'sidebar_topbar'_'sidebar_main'] supports-[height:100dvh]:h-[100dvh] h-screen max-[700px]:grid-cols-[0_1fr]",
        collapsed ? 'grid-cols-[64px_1fr]' : 'grid-cols-[252px_1fr]',
      )}
    >
      {/*
        First focusable element on the page. Hidden until focused, so a keyboard
        user can jump past the sidebar navigation straight to the panel content
        rather than tabbing through every nav item on every page.
      */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[200] focus:rounded-md focus:border focus:border-[var(--border-c)] focus:bg-[var(--bg-1)] focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-[var(--text-0)]"
      >
        Skip to content
      </a>
      <aside
        id="app-sidebar"
        className={cn(
          'flex flex-col overflow-hidden border-r border-[var(--border-c)] bg-[var(--bg-1)] transition-[width] [grid-area:sidebar] max-[700px]:fixed max-[700px]:left-0 max-[700px]:top-0 max-[700px]:z-[100] max-[700px]:h-full max-[700px]:w-[252px] max-[700px]:pb-[env(safe-area-inset-bottom)] max-[700px]:transition-[transform,visibility]',
          // Off-canvas *and* invisible: `visibility` takes the links out of the tab order and
          // the accessibility tree, so a closed drawer is not a keyboard labyrinth on a phone.
          mobileOpen
            ? 'max-[700px]:visible max-[700px]:translate-x-0'
            : 'max-[700px]:invisible max-[700px]:-translate-x-full',
        )}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-[var(--border-c)] px-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_0_18px_-4px_var(--accent-glow)] [&>svg]:h-[18px] [&>svg]:w-[18px]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          <div className={cn('flex flex-col leading-[1.1]', collapsed && 'hidden')}>
            <span className="text-[15px] font-bold tracking-[-0.01em]">LoFi AI Studio</span>
            <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-2)]">
              Local First AI Omnitool
            </span>
          </div>
        </div>

        <AccountMenu collapsed={collapsed} />

        <nav className="flex-1 overflow-y-auto px-2 pb-3">
          {navGroups.map((group) => (
            <div className="mt-3.5" key={group.title}>
              <div
                className={cn(
                  'px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)]',
                  collapsed && 'hidden',
                )}
              >
                {group.title}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const badge = badges[item.view] ?? item.badge;
                return (
                  <NavLink
                    key={item.view}
                    to={pathForView(item.view)}
                    className={({ isActive }) =>
                      cn(
                        'relative my-px flex w-full cursor-pointer items-center gap-[11px] rounded-md px-3 py-2 text-left text-[13.5px] font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-2)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 [&>svg]:opacity-85',
                        collapsed && 'justify-center p-[9px]',
                        isActive &&
                          "bg-gradient-to-r from-[rgba(124,92,255,0.18)] to-[rgba(124,92,255,0.04)] text-[var(--text-0)] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-[2px] before:bg-[var(--accent)] before:content-['']",
                      )
                    }
                  >
                    <Icon />
                    <span className={collapsed ? 'hidden' : undefined}>{VIEW_LABELS[item.view]}</span>
                    {badge && (
                      <span
                        className={cn(
                          'ml-auto rounded-[10px] bg-[var(--bg-3)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-1)]',
                          collapsed && 'hidden',
                        )}
                      >
                        {badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      {/* The drawer's scrim. Only rendered while it is open, so it can never eat a tap at
          desktop widths, and it is a real button so it is reachable and announced. */}
      {isNarrow && mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-[90] cursor-default bg-black/50"
        />
      )}

      <header className="flex items-center gap-3.5 border-b border-[var(--border-c)] bg-[var(--bg-1)] px-5 [grid-area:topbar] max-[700px]:gap-2 max-[700px]:px-2">
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4 max-[700px]:h-10 max-[700px]:w-10"
            onClick={() => (isNarrow ? setMobileOpen((open) => !open) : setCollapsed((c) => !c))}
            title={isNarrow ? 'Navigation' : 'Toggle sidebar'}
            aria-label={isNarrow ? 'Navigation' : 'Toggle sidebar'}
            aria-controls="app-sidebar"
            aria-expanded={isNarrow ? mobileOpen : !collapsed}
          >
            <Menu />
          </button>
          <div className="flex items-center gap-1.5 text-[13px] text-[var(--text-2)] max-[700px]:hidden">
            <span>{breadcrumbGroup}</span>
            <span className="text-[var(--text-3)]">/</span>
            <span className="font-semibold text-[var(--text-0)]">{activeViewLabel}</span>
          </div>
        </div>

        <div className="relative ml-auto max-w-[520px] flex-1 max-[700px]:max-w-none">
          <Search className="absolute left-[11px] top-[9px] h-4 w-4 text-[var(--text-3)]" />
          <Input
            type="text"
            className="h-[34px] rounded-[10px] px-9 placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-[var(--bg-3)] focus:shadow-[0_0_0_3px_rgba(124,92,255,0.15)]"
            placeholder="Search agents, skills, workflows, models..."
            onFocus={() => setCommandOpen(true)}
          />
          <span className="absolute right-2 top-[7px] rounded border border-[var(--border-c)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-3)] max-[700px]:hidden">
            Ctrl K
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] [&>svg]:h-3.5 [&>svg]:w-3.5"
            title="Toggle theme"
            onClick={toggleTheme}
          >
            {(() => {
              const effective =
                theme === 'system'
                  ? window.matchMedia('(prefers-color-scheme: dark)').matches
                    ? 'dark'
                    : 'light'
                  : theme;
              return effective === 'dark' ? <Sun /> : <Moon />;
            })()}
          </button>
          {/* The notification centre lists the toasts the app actually raised. */}
          <NotificationCenter />
          <button
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] [&>svg]:h-3.5 [&>svg]:w-3.5',
            )}
            onClick={() => openDrawer('quick-create')}
          >
            <Plus />
            <span className="max-[700px]:hidden">Create</span>
          </button>
          {/*
            The assistant trigger. The badge is a real count (channel drafts waiting for a human) from
            the same read as the Chat nav badge; with nothing waiting there is no badge at all.
          */}
          <button
            className={cn(
              'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors [&>svg]:h-4 [&>svg]:w-4',
              assistantOpen
                ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                : 'bg-transparent text-[var(--text-1)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]',
            )}
            title="Assistant (Ctrl+J)"
            aria-label={assistantBadge > 0 ? `Assistant — ${assistantBadge} waiting for approval` : 'Assistant'}
            aria-pressed={assistantOpen}
            onClick={() => setAssistantOpen(!assistantOpen)}
          >
            <Bot />
            {assistantBadge > 0 && (
              <span className="absolute right-0.5 top-0.5 grid min-w-[15px] place-items-center rounded-full border-2 border-[var(--bg-1)] bg-[var(--red)] px-[3px] text-[9.5px] font-bold leading-[11px] text-white">
                {assistantBadge}
              </span>
            )}
          </button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        // Focus is deliberately *not* suppressed here: this is the skip link's
        // target, and the focus ring is what confirms where the user landed.
        className="relative overflow-y-auto bg-[var(--bg-0)] pb-[env(safe-area-inset-bottom)] [grid-area:main]"
      >
        <ErrorBoundary>
          <Suspense fallback={<PanelLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <CommandPalette />
      <QuickDrawer />
      {/*
        The assistant replaces the floating chat launcher *and* the `ChatBox` it opened: one surface,
        one trigger (the top bar's), one conversation model (a real `ChatSession`). See
        `docs/refactor/12-assistant-sprint.md`.
      */}
      {showOnboarding && <OnboardingWizard onClose={finishOnboarding} />}

      {assistantOpen && (
        <Suspense fallback={null}>
          <AssistantDock view={activeHandle?.view ?? null} />
        </Suspense>
      )}
      <div className="fixed bottom-4 right-4 z-[120] flex flex-col gap-2">
        {toasts.map((toast) => (
          <button
            className="flex min-w-[220px] max-w-[360px] cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-1)] px-3 py-2.5 text-left text-[var(--text-0)] shadow-[var(--shadow-md)]"
            key={toast.id}
            onClick={() => dismissToast(toast.id)}
          >
            <CheckMark />
            <span>{toast.message}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
