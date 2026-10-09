import { Suspense, useEffect, useState } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { NavLink, Outlet, useMatches, useNavigate } from 'react-router-dom';
import { Bell, Bot, LogOut, Menu, Moon, Plus, Search, Sun } from 'lucide-react';
import { useAppStore, VIEW_LABELS, type View } from '@/stores';
import { useConnectRuntimes } from '@/lib/queries/runtimes';
import { JAYNE_AGENT_ID } from '@lofiaistudio/shared';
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

function PanelLoading() {
  return <div className="orch-panel">Loading...</div>;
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
    ? agents.find((agent) => agent.id === selectedAgentChatId) ?? null
    : null;
  const defaultAgent = agents.find((agent) => agent.id === JAYNE_AGENT_ID) ?? agents[0] ?? null;
  // Admin surfaces (accounts/roles/orgs) are hidden for non-admin roles once auth is set up.
  const isAdmin = user ? (user.role === 'owner' || user.role === 'admin') : true;
  const ADMIN_VIEWS = new Set<View>(['users', 'roles', 'organizations']);
  const navGroups = NAV
    .map((group) => (isAdmin ? group : { ...group, items: group.items.filter((item) => !ADMIN_VIEWS.has(item.view)) }))
    .filter((group) => group.items.length > 0);

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };
  const chatParticipant: ChatParticipant | null = selectedChatAgent ?? defaultAgent
    ? {
        kind: 'agent',
        id: (selectedChatAgent ?? defaultAgent)!.id,
        agentId: (selectedChatAgent ?? defaultAgent)!.id,
        name: (selectedChatAgent ?? defaultAgent)!.name,
        role: (selectedChatAgent ?? defaultAgent)!.role,
        avatar: (selectedChatAgent ?? defaultAgent)!.avatar,
        avatarImageUrl: (selectedChatAgent ?? defaultAgent)!.avatarImageUrl,
        colorA: (selectedChatAgent ?? defaultAgent)!.colorA,
        colorB: (selectedChatAgent ?? defaultAgent)!.colorB,
        model: (selectedChatAgent ?? defaultAgent)!.model,
        systemPrompt: (selectedChatAgent ?? defaultAgent)!.systemPrompt,
        greeting: (selectedChatAgent ?? defaultAgent)!.greeting ?? `Hi, I am ${(selectedChatAgent ?? defaultAgent)!.name}. I can help you get started with LoFi AI Studio.`,
      }
    : null;

  return (
    <div className={cn('orch-app', collapsed && 'collapsed')}>
      <aside className="orch-sidebar">
        <div className="orch-sidebar-header">
          <div className="orch-logo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          <div className="orch-brand">
            <span className="name">LoFi AI Studio</span>
            <span className="tag">Local First AI Omnitool</span>
          </div>
        </div>
        
        <div className="orch-ws">
          <div className="orch-ws-avatar">{user ? user.name.trim().charAt(0).toUpperCase() : 'B'}</div>
          <div className="orch-ws-info">
            <div className="ws-name" style={{ textAlign: 'left' }}>{user ? user.name : "Brandon's Studio"}</div>
            <div className="ws-mode">{executionMode === 'local' ? 'Local Only' : 'Cloud Enabled'}</div>
          </div>
          {user && (
            <button
              className="orch-icon-btn"
              title="Sign out"
              style={{ marginLeft: 'auto' }}
              onClick={(e) => { e.stopPropagation(); void handleSignOut(); }}
            >
              <LogOut size={14} />
            </button>
          )}
        </div>

        <nav className="orch-nav">
          {navGroups.map((group) => (
            <div className="orch-nav-section" key={group.title}>
              <div className="orch-nav-section-title">{group.title}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const badge = badgeFor(item.view, item.badge);
                return (
                  <NavLink
                    key={item.view}
                    to={pathForView(item.view)}
                    className={({ isActive }) => cn('orch-nav-item', isActive && 'active')}
                  >
                    <Icon />
                    <span>{VIEW_LABELS[item.view]}</span>
                    {badge && <span className="badge">{badge}</span>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

      </aside>

      <header className="orch-topbar">
        <div className="orch-topbar-left">
          <button className="orch-icon-btn" onClick={() => setCollapsed((c) => !c)} title="Toggle sidebar">
            <Menu />
          </button>
          <div className="orch-crumbs">
            <span>{breadcrumbGroup}</span>
            <span className="sep">/</span>
            <span className="current">{activeViewLabel}</span>
          </div>
        </div>

        <div className="orch-search">
          <Search />
          <input type="text" placeholder="Search agents, skills, workflows, models..." onFocus={() => setCommandOpen(true)} />
          <span className="orch-kbd">Ctrl K</span>
        </div>

        <div className="orch-topbar-actions">
          <button className="orch-btn ghost sm" title="Toggle theme" onClick={() => {
            const effective = theme === 'system'
              ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
              : theme;
            setTheme(effective === 'dark' ? 'light' : 'dark');
          }}>
            {(() => {
              const effective = theme === 'system'
                ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
                : theme;
              return effective === 'dark' ? <Sun /> : <Moon />;
            })()}
          </button>
          <button className="orch-icon-btn" title="Notifications" onClick={() => navigate(pathForView('activity'))}>
            <Bell />
            <span className="orch-notif-dot" />
          </button>
          <button className="orch-btn primary sm" onClick={() => openDrawer('quick-create')}>
            <Plus />
            Create
          </button>
        </div>
      </header>

      <main className="orch-main">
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
        className={cn('orch-fab', chatOpen && 'open')}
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
      <div className="orch-toasts">
        {toasts.map((toast) => (
          <button className="orch-toast" key={toast.id} onClick={() => dismissToast(toast.id)}>
            <CheckMark />
            <span>{toast.message}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
