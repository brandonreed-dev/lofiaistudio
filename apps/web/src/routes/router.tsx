import { lazy } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { ProjectEditorPage } from '@/components/panels/projects/ProjectEditorPage';
import type { View } from '@/stores';
import { APP_ROUTES, DEDICATED_PANEL_VIEWS, ORCHESTRATION_VIEWS, isViewRouted } from './routePaths';

const DashboardPanel = lazy(() => import('@/components/panels/dashboard/DashboardPanel').then((m) => ({ default: m.DashboardPanel })));
const TextPanel = lazy(() => import('@/components/panels/chat/TextPanel').then((m) => ({ default: m.TextPanel })));
const ImagePanel = lazy(() => import('@/components/panels/image/ImagePanel').then((m) => ({ default: m.ImagePanel })));
const AudioPanel = lazy(() => import('@/components/panels/audio/AudioPanel').then((m) => ({ default: m.AudioPanel })));
const VideoPanel = lazy(() => import('@/components/panels/video/VideoPanel').then((m) => ({ default: m.VideoPanel })));
const Model3DPanel = lazy(() => import('@/components/panels/model3d/Model3DPanel').then((m) => ({ default: m.Model3DPanel })));
const InboxPanel = lazy(() => import('@/components/panels/inbox/InboxPanel').then((m) => ({ default: m.InboxPanel })));
const UsersPanel = lazy(() => import('@/components/panels/users/UsersPanel').then((m) => ({ default: m.UsersPanel })));
const AgentsPanel = lazy(() => import('@/components/panels/agents/AgentsPanel').then((m) => ({ default: m.AgentsPanel })));
const WorkflowsPanel = lazy(() => import('@/components/panels/workflows/WorkflowsPanel').then((m) => ({ default: m.WorkflowsPanel })));
const SkillsPanel = lazy(() => import('@/components/panels/skills/SkillsPanel').then((m) => ({ default: m.SkillsPanel })));
const TasksPanel = lazy(() => import('@/components/panels/tasks/TasksPanel').then((m) => ({ default: m.TasksPanel })));
const StoragePanel = lazy(() => import('@/components/panels/storage/StoragePanel').then((m) => ({ default: m.StoragePanel })));
const CodePanel = lazy(() => import('@/components/panels/code/CodePanel').then((m) => ({ default: m.CodePanel })));
const ProjectsPanel = lazy(() => import('@/components/panels/projects/ProjectsPanel').then((m) => ({ default: m.ProjectsPanel })));
const OrchestrationPanel = lazy(() => import('@/components/panels/OrchestrationPanel').then((m) => ({ default: m.OrchestrationPanel })));

/**
 * Dedicated panel component for each view in `DEDICATED_PANEL_VIEWS`
 * (see `routePaths.ts`). Views in `ORCHESTRATION_VIEWS` share
 * `OrchestrationPanel` instead, and `project-editor` has its own page.
 */
const VIEW_PANELS: Partial<Record<View, ComponentType>> = {
  dashboard: DashboardPanel,
  text: TextPanel,
  image: ImagePanel,
  audio: AudioPanel,
  video: VideoPanel,
  '3d': Model3DPanel,
  inbox: InboxPanel,
  code: CodePanel,
  agents: AgentsPanel,
  workflows: WorkflowsPanel,
  skills: SkillsPanel,
  tasks: TasksPanel,
  storage: StoragePanel,
  projects: ProjectsPanel,
  users: UsersPanel,
  organizations: UsersPanel,
  roles: UsersPanel,
};

// Fail fast (in dev) if a routed view has no panel mapping — otherwise it
// would silently redirect to the dashboard at runtime.
for (const def of APP_ROUTES) {
  if (!isViewRouted(def.view) || (DEDICATED_PANEL_VIEWS.includes(def.view) && !(def.view in VIEW_PANELS))) {
    throw new Error(`[router] No panel mapped for routed view "${def.view}"`);
  }
}

/** Handle attached to each route so the topbar can read view metadata via `useMatches()`. */
export interface AppRouteHandle {
  view: View;
}

function viewElement(view: View): ReactNode {
  if (view === 'project-editor') {
    return <ProjectEditorPage />;
  }
  if (ORCHESTRATION_VIEWS.includes(view)) {
    return <OrchestrationPanel view={view} />;
  }
  const Panel = VIEW_PANELS[view];
  return Panel ? <Panel /> : <Navigate to="/dashboard" replace />;
}

/** `/` and unknown URLs land on the dashboard. */
const INDEX_AND_FALLBACK = [
  { index: true, element: <Navigate to="/dashboard" replace /> },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
];

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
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
]);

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
