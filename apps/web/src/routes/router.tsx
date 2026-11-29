import { lazy, Suspense, useEffect } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { createBrowserRouter, createHashRouter, Navigate, useLocation, type RouteObject } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { useAuthStore } from '@/stores/authStore';
import type { View } from '@/stores';
import { APP_ROUTES } from './routePaths';

// Every routed view owns a page component, loaded lazily for code splitting.
// `reports`/`posts`/`issues`/`plugins` are placeholders until built out.
//
// `AuthPage` and `ProjectEditorPage` are lazy too: importing them eagerly put the auth form and
// the ReactFlow project editor in the shell chunk, which is the same problem the routes were
// meant to solve.
const AuthPage = lazy(() => import('@/components/panels/auth/AuthPage').then((m) => ({ default: m.AuthPage })));
const ProjectEditorPage = lazy(() =>
  import('@/components/panels/projects/ProjectEditorPage').then((m) => ({ default: m.ProjectEditorPage })),
);
const DashboardPage = lazy(() =>
  import('@/components/panels/dashboard/DashboardPanel').then((m) => ({ default: m.DashboardPanel })),
);
const TextPage = lazy(() => import('@/components/panels/chat/ChatPanel').then((m) => ({ default: m.ChatPanel })));
const ImagePage = lazy(() => import('@/components/panels/image/ImagePanel').then((m) => ({ default: m.ImagePanel })));
const AudioPage = lazy(() => import('@/components/panels/audio/AudioPanel').then((m) => ({ default: m.AudioPanel })));
const VideoPage = lazy(() => import('@/components/panels/video/VideoPanel').then((m) => ({ default: m.VideoPanel })));
const Model3DPage = lazy(() =>
  import('@/components/panels/model3d/Model3DPanel').then((m) => ({ default: m.Model3DPanel })),
);
const InboxPage = lazy(() => import('@/components/panels/inbox/InboxPanel').then((m) => ({ default: m.InboxPanel })));
const SocialsPage = lazy(() =>
  import('@/components/panels/socials/SocialsPanel').then((m) => ({ default: m.SocialsPanel })),
);
const UsersPage = lazy(() => import('@/components/panels/users/UsersPanel').then((m) => ({ default: m.UsersPanel })));
const AgentsPage = lazy(() =>
  import('@/components/panels/agents/AgentsPanel').then((m) => ({ default: m.AgentsPanel })),
);
const WorkflowsPage = lazy(() =>
  import('@/components/panels/workflows/WorkflowsPanel').then((m) => ({ default: m.WorkflowsPanel })),
);
const SkillsPage = lazy(() =>
  import('@/components/panels/skills/SkillsPanel').then((m) => ({ default: m.SkillsPanel })),
);
const TasksPage = lazy(() => import('@/components/panels/tasks/TasksPanel').then((m) => ({ default: m.TasksPanel })));
const JobsPage = lazy(() => import('@/components/panels/jobs/JobsPanel').then((m) => ({ default: m.JobsPanel })));
const CalendarPage = lazy(() =>
  import('@/components/panels/calendar/CalendarPanel').then((m) => ({ default: m.CalendarPanel })),
);
const StoragePage = lazy(() =>
  import('@/components/panels/storage/StoragePanel').then((m) => ({ default: m.StoragePanel })),
);
const CodePage = lazy(() => import('@/components/panels/code/CodePanel').then((m) => ({ default: m.CodePanel })));
const ProjectsPage = lazy(() =>
  import('@/components/panels/projects/ProjectsPanel').then((m) => ({ default: m.ProjectsPanel })),
);
const ServersPanel = lazy(() =>
  import('@/components/panels/servers/ServersPanel').then((m) => ({ default: m.ServersPanel })),
);
const ModelsPanel = lazy(() =>
  import('@/components/panels/models/ModelsPanel').then((m) => ({ default: m.ModelsPanel })),
);
const ActivityPanel = lazy(() =>
  import('@/components/panels/activity/ActivityPanel').then((m) => ({ default: m.ActivityPanel })),
);
const IntegrationsPanel = lazy(() =>
  import('@/components/panels/integrations/IntegrationsPanel').then((m) => ({ default: m.IntegrationsPanel })),
);
const LicensePanel = lazy(() =>
  import('@/components/panels/license/LicensePanel').then((m) => ({ default: m.LicensePanel })),
);
const SettingsPanel = lazy(() =>
  import('@/components/panels/settings/SettingsPanel').then((m) => ({ default: m.SettingsPanel })),
);
const ComingSoonPanel = lazy(() =>
  import('@/components/panels/comingsoon/ComingSoonPanel').then((m) => ({ default: m.ComingSoonPanel })),
);

/**
 * Page component for each routed view. The special `project-editor` view has
 * its own page rendered directly in `viewElement()` below.
 *
 * If a view is added to `APP_ROUTES` without an entry here, the dev-time
 * validation loop below throws immediately.
 */
const VIEW_PAGES: Partial<Record<View, ComponentType>> = {
  dashboard: DashboardPage,
  text: TextPage,
  image: ImagePage,
  audio: AudioPage,
  video: VideoPage,
  '3d': Model3DPage,
  inbox: InboxPage,
  socials: SocialsPage,
  code: CodePage,
  agents: AgentsPage,
  workflows: WorkflowsPage,
  skills: SkillsPage,
  tasks: TasksPage,
  jobs: JobsPage,
  calendar: CalendarPage,
  storage: StoragePage,
  projects: ProjectsPage,
  users: UsersPage,
  organizations: UsersPage,
  roles: RolesRedirect,
  servers: ServersPanel,
  models: ModelsPanel,
  activity: ActivityPanel,
  integrations: IntegrationsPanel,
  license: LicensePanel,
  settings: SettingsPanel,
  reports: ComingSoonPanel,
  posts: PostsRedirect,
  issues: ComingSoonPanel,
  plugins: ComingSoonPanel,
};

// Fail fast (in dev) if a routed view has no page mapping — otherwise it
// would silently redirect to the dashboard at runtime.
for (const def of APP_ROUTES) {
  if (def.view !== 'project-editor' && !(def.view in VIEW_PAGES)) {
    throw new Error(`[router] No page mapped for routed view "${def.view}"`);
  }
}

/**
 * `/roles` folded into the Users panel's Roles tab.
 *
 * The route survives so an existing bookmark, or `pathForView('roles')`, still
 * lands somewhere sensible instead of falling through to the dashboard. The
 * redirect carries `?tab=roles` because the Users panel reads its tab from the
 * URL — that is what makes this a real deep link rather than a bounce.
 */
function RolesRedirect() {
  return <Navigate to="/users?tab=roles" replace />;
}

/**
 * `/posts` folded into the Socials panel's queue.
 *
 * `/posts` was a ComingSoon placeholder from the first route table — the last survivor of the mock's
 * "Posts" item. The queue is what it was pointing at, so the route lands on that tab; the entry
 * survives so an existing bookmark keeps working, exactly as `/roles` does.
 */
function PostsRedirect() {
  return <Navigate to="/socials?tab=queue" replace />;
}

/** Handle attached to each route so the topbar can read view metadata via `useMatches()`. */
export interface AppRouteHandle {
  view: View;
}

function viewElement(view: View): ReactNode {
  if (view === 'project-editor') {
    return (
      <Suspense fallback={<div className="p-6 text-[var(--text-2)]">Loading…</div>}>
        <ProjectEditorPage />
      </Suspense>
    );
  }
  const Page = VIEW_PAGES[view];
  return Page ? <Page /> : <Navigate to="/dashboard" replace />;
}

/**
 * Auth gate (v0.2.0): wraps the app shell. Once auth is enforced (an account
 * exists and sign-in is on), any unauthenticated visit bounces to /login.
 *
 * A **fresh install has no users**, and that now also bounces to /login: the first screen is the
 * owner-account setup, not an open workspace. Registering that account flips auth on, so every
 * later visit is gated by the normal rule. A studio that deliberately runs with auth off but
 * already has accounts stays open, preserving the local-first choice.
 */
function RequireAuth({ children }: { children: ReactNode }) {
  const { initialized, user, status, load } = useAuthStore();

  useEffect(() => {
    if (!initialized) void load();
  }, [initialized, load]);

  if (!initialized) {
    return <div className="p-6 text-[var(--text-2)]">Loading…</div>;
  }
  const needsSetup = status ? !status.hasUsers : false;
  if ((status?.enabled || needsSetup) && !user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

/** `/` and unknown URLs land on the dashboard. */
const INDEX_AND_FALLBACK = [
  { index: true, element: <Navigate to="/dashboard" replace /> },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
];

const ROUTES: RouteObject[] = [
  {
    path: '/',
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    children: [
      ...INDEX_AND_FALLBACK.slice(0, 1),
      ...APP_ROUTES.map((def) => ({
        path: def.path,
        element: viewElement(def.view),
        handle: { view: def.view } satisfies AppRouteHandle,
      })),
      ...INDEX_AND_FALLBACK.slice(1),
    ],
  },
  {
    path: '/login',
    element: (
      <Suspense fallback={<div className="p-6 text-[var(--text-2)]">Loading…</div>}>
        <AuthPage />
      </Suspense>
    ),
  },
];

/**
 * The router for the surface that is running.
 *
 * The web/PWA is served by the Studio, so **browser** history works: `/dashboard` is a
 * real URL the server answers with the document. A Capacitor shell has no such files —
 * it loads bundled assets from `capacitor://localhost` (iOS) or `https://localhost`
 * (Android) — so a path-based navigation would ask for an asset that does not exist. The
 * shell therefore uses **hash** history, where `/dashboard` lives after `#` and never
 * reaches the asset server. The route table is the same one; only the history differs.
 */
export function createStudioRouter(mode: 'browser' | 'hash' = 'browser') {
  return mode === 'hash' ? createHashRouter(ROUTES) : createBrowserRouter(ROUTES);
}

/** The web/PWA router. The shell builds its own hash router after the connect screen. */
export const router = createStudioRouter('browser');

/**
 * Derives the currently active `View` from the URL.
 * Use this instead of reading navigation state from the app store —
 * the URL is the single source of truth.
 */
export function useActiveView(): View | null {
  const { pathname } = useLocation();
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return 'dashboard';
  const match = APP_ROUTES.find((def) => {
    const parts = def.path.split('/');
    if (parts.length !== segments.length) return false;
    return parts.every((part, index) => part.startsWith(':') || part === segments[index]);
  });
  return match ? match.view : null;
}
