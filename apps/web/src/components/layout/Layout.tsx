import { Suspense, useEffect, useState } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { NavLink, Outlet, useMatches, useNavigate } from 'react-router-dom';
import { Bell, Bot, LogOut, Menu, Moon, Plus, Search, Sun } from 'lucide-react';
import { useAppStore, VIEW_LABELS, type View } from '@/stores';
import { useConnectRuntimes } from '@/lib/queries/runtimes';
import { JAYNE_AGENT_ID } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useAuthStore } from '@/stores/authStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ChatBox, type ChatParticipant } from '@/components/chat/ChatBox';
import { cn } from '@/lib/utils';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { CommandPalette } from './CommandPalette';
import { QuickDrawer } from './QuickDrawer';
import { CheckMark } from './CheckMark';
import { NAV, breadcrumbGroupFor } from './navigation';
import { pathForView } from '@/routes/routePaths';
import { Input } from '@/components/ui/input';

function PanelLoading() {
  return <div className="p-6 text-[var(--text-2)]">Loading...</div>;
}

export function Layout() {
  const navigate = useNavigate();
  const { executionMode } = useAppStore();
  const { mutate: connectRuntimes } = useConnectRuntimes();
  const { user, logout } = useAuthStore();
  const {
    setCommandOpen,
    agentChatOpen: chatOpen,
    setAgentChatOpen: setChatOpen,
    selectedAgentChatId,
    setSelectedAgentChatId,
    toasts,
    dismissToast,
    openDrawer,
  } = useOrchestrationStore();
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: skills = [] } = useCollection('skills');
  const { data: tasks = [] } = useCollection('tasks');
  const [collapsed, setCollapsed] = useState(false);
  const { theme, setTheme } = useAppStore();

  // Hydrate the global stores once when the app shell mounts. The sidebar
  // badges and the Servers/Projects panels all read from these stores, so they
  // must be populated up front rather than lazily on each panel's first visit.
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
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(true);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
        event.preventDefault();
        setCollapsed((value) => !value);
      }
      if (event.key === 'Escape') {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandOpen]);

  const badgeFor = (view: string, fallback?: string) => {
    if (view === 'agents') return String(agents.length);
    if (view === 'workflows') return String(workflows.length);
    if (view === 'skills') return String(skills.length);
    if (view === 'tasks') return String(tasks.length);
    return fallback;
  };

  // Active view is derived from the matched route (see routes/router.tsx handles).
  const matches = useMatches();
  const activeHandle = matches[matches.length - 1]?.handle as { view: View } | undefined;
  const breadcrumbGroup = activeHandle ? breadcrumbGroupFor(activeHandle.view) : '';
  const activeViewLabel = activeHandle ? VIEW_LABELS[activeHandle.view] : '';
  const selectedChatAgent = selectedAgentChatId
    ? (agents.find((agent) => agent.id === selectedAgentChatId) ?? null)
    : null;
  const defaultAgent = agents.find((agent) => agent.id === JAYNE_AGENT_ID) ?? agents[0] ?? null;
  // Admin surfaces (accounts/roles/orgs) are hidden for non-admin roles once auth is set up.
  const isAdmin = user ? user.role === 'owner' || user.role === 'admin' : true;
  const ADMIN_VIEWS = new Set<View>(['users', 'roles', 'organizations']);
  const navGroups = NAV.map((group) =>
    isAdmin ? group : { ...group, items: group.items.filter((item) => !ADMIN_VIEWS.has(item.view)) },
  ).filter((group) => group.items.length > 0);

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };
  const chatParticipant: ChatParticipant | null =
    (selectedChatAgent ?? defaultAgent)
      ? {
          kind: 'agent',
          id: (selectedChatAgent ?? defaultAgent)!.id,
          agentId: (selectedChatAgent ?? defaultAgent)!.id,
          name: (selectedChatAgent ?? defaultAgent)!.name,
          role: (selectedChatAgent ?? defaultAgent)!.role,
          avatar: (selectedChatAgent ?? defaultAgent)!.avatar,
          ...defined('avatarImageUrl', (selectedChatAgent ?? defaultAgent)!.avatarImageUrl),
          colorA: (selectedChatAgent ?? defaultAgent)!.colorA,
          colorB: (selectedChatAgent ?? defaultAgent)!.colorB,
          model: (selectedChatAgent ?? defaultAgent)!.model,
          systemPrompt: (selectedChatAgent ?? defaultAgent)!.systemPrompt,
          greeting:
            (selectedChatAgent ?? defaultAgent)!.greeting ??
            `Hi, I am ${(selectedChatAgent ?? defaultAgent)!.name}. I can help you get started with LoFi AI Studio.`,
        }
      : null;

  return (
    <div
      className={cn(
        "grid h-screen grid-rows-[56px_1fr] bg-[var(--bg-0)] text-[var(--text-0)] [grid-template-areas:'sidebar_topbar'_'sidebar_main'] max-[700px]:grid-cols-[0_1fr]",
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
      <aside className="flex flex-col overflow-hidden border-r border-[var(--border-c)] bg-[var(--bg-1)] transition-[width] [grid-area:sidebar] max-[700px]:fixed max-[700px]:left-0 max-[700px]:top-0 max-[700px]:z-[100] max-[700px]:h-full max-[700px]:w-[252px] max-[700px]:-translate-x-full">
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

        <div
          className={cn(
            'm-3 flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-3)]',
            collapsed ? 'justify-center p-1.5' : 'px-3 py-2.5',
          )}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#ec4899] to-[#f59e0b] text-[13px] font-bold text-white">
            {user ? user.name.trim().charAt(0).toUpperCase() : 'B'}
          </div>
          <div className={cn('min-w-0 flex-1', collapsed && 'hidden')}>
            <div className="truncate text-left text-[13px] font-semibold">{user ? user.name : "Brandon's Studio"}</div>
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--green)] before:h-1.5 before:w-1.5 before:rounded-full before:bg-[var(--green)] before:shadow-[0_0_6px_var(--green)] before:content-['']">
              {executionMode === 'local' ? 'Local Only' : 'Cloud Enabled'}
            </div>
          </div>
          {user && (
            <button
              className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4 ml-auto"
              title="Sign out"
              onClick={(e) => {
                e.stopPropagation();
                void handleSignOut();
              }}
            >
              <LogOut size={14} />
            </button>
          )}
        </div>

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
                const badge = badgeFor(item.view, item.badge);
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

      <header className="flex items-center gap-3.5 border-b border-[var(--border-c)] bg-[var(--bg-1)] px-5 [grid-area:topbar]">
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4"
            onClick={() => setCollapsed((c) => !c)}
            title="Toggle sidebar"
          >
            <Menu />
          </button>
          <div className="flex items-center gap-1.5 text-[13px] text-[var(--text-2)]">
            <span>{breadcrumbGroup}</span>
            <span className="text-[var(--text-3)]">/</span>
            <span className="font-semibold text-[var(--text-0)]">{activeViewLabel}</span>
          </div>
        </div>

        <div className="relative ml-auto max-w-[520px] flex-1">
          <Search className="absolute left-[11px] top-[9px] h-4 w-4 text-[var(--text-3)]" />
          <Input
            type="text"
            className="h-[34px] rounded-[10px] px-9 placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-[var(--bg-3)] focus:shadow-[0_0_0_3px_rgba(124,92,255,0.15)]"
            placeholder="Search agents, skills, workflows, models..."
            onFocus={() => setCommandOpen(true)}
          />
          <span className="absolute right-2 top-[7px] rounded border border-[var(--border-c)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-3)]">
            Ctrl K
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] [&>svg]:h-3.5 [&>svg]:w-3.5"
            title="Toggle theme"
            onClick={() => {
              const effective =
                theme === 'system'
                  ? window.matchMedia('(prefers-color-scheme: dark)').matches
                    ? 'dark'
                    : 'light'
                  : theme;
              setTheme(effective === 'dark' ? 'light' : 'dark');
            }}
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
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] [&>svg]:h-4 [&>svg]:w-4"
            title="Notifications"
            onClick={() => navigate(pathForView('activity'))}
          >
            <Bell />
            <span className="absolute right-[7px] top-[7px] h-[7px] w-[7px] rounded-full border-2 border-[var(--bg-1)] bg-[var(--red)]" />
          </button>
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] [&>svg]:h-3.5 [&>svg]:w-3.5"
            onClick={() => openDrawer('quick-create')}
          >
            <Plus />
            Create
          </button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        // Focus is deliberately *not* suppressed here: this is the skip link's
        // target, and the focus ring is what confirms where the user landed.
        className="relative overflow-y-auto bg-[var(--bg-0)] [grid-area:main]"
      >
        <ErrorBoundary>
          <Suspense fallback={<PanelLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <CommandPalette />
      <QuickDrawer />
      <ChatBox isOpen={chatOpen} participant={chatParticipant} onClose={() => setChatOpen(false)} />
      <button
        className={cn(
          'fixed bottom-[76px] right-[18px] z-[70] grid h-12 w-12 cursor-pointer place-items-center rounded-2xl bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[var(--shadow-lg)] transition-transform [&>svg]:h-[21px] [&>svg]:w-[21px]',
          chatOpen && '-translate-y-1',
        )}
        title="Open chat"
        onClick={() => {
          if (chatOpen) {
            setChatOpen(false);
            return;
          }
          setSelectedAgentChatId(null);
          setChatOpen(true);
        }}
      >
        <Bot />
      </button>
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
