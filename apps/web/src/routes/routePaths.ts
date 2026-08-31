import type { View } from '@/stores';

/**
 * Single source of truth for the app's URL structure.
 *
 * Each entry maps a URL path to the `View` it renders. This table is consumed by:
 *  - the router (`routes/router.tsx`) to create the route objects
 *  - the sidebar / any programmatic navigation via `pathForView()`
 *  - `useActiveView()` to derive the current view from the URL
 *
 * The URL is the source of truth for navigation — there is no `activeView`
 * state in the app store anymore.
 */
export interface AppRouteDef {
  /** Path relative to the app root, without leading or trailing slash. */
  path: string;
  view: View;
}

export const APP_ROUTES: AppRouteDef[] = [
  { path: 'dashboard', view: 'dashboard' },
  { path: 'text', view: 'text' },
  { path: 'image', view: 'image' },
  { path: 'audio', view: 'audio' },
  { path: 'video', view: 'video' },
  { path: '3d', view: '3d' },
  { path: 'inbox', view: 'inbox' },
  { path: 'code', view: 'code' },
  { path: 'agents', view: 'agents' },
  { path: 'workflows', view: 'workflows' },
  { path: 'skills', view: 'skills' },
  { path: 'tasks', view: 'tasks' },
  { path: 'storage', view: 'storage' },
  { path: 'projects', view: 'projects' },
  { path: 'projects/:projectId', view: 'project-editor' },
  { path: 'users', view: 'users' },
  { path: 'organizations', view: 'organizations' },
  { path: 'roles', view: 'roles' },
  { path: 'servers', view: 'servers' },
  { path: 'models', view: 'models' },
  { path: 'activity', view: 'activity' },
  { path: 'integrations', view: 'integrations' },
  { path: 'license', view: 'license' },
  { path: 'settings', view: 'settings' },
  { path: 'reports', view: 'reports' },
  { path: 'posts', view: 'posts' },
  { path: 'issues', view: 'issues' },
  { path: 'plugins', view: 'plugins' },
];

/** Absolute URL path for a view, e.g. `pathForView('dashboard')` → `/dashboard`. */
export function pathForView(view: View): string {
  const route = APP_ROUTES.find((entry) => entry.view === view);
  return route ? `/${route.path}` : '/';
}

/**
 * Views rendered through the shared OrchestrationPanel shell
 * (header + data loading + per-view sub-panel rendering).
 */
export const ORCHESTRATION_VIEWS: View[] = [
  'servers',
  'models',
  'activity',
  'integrations',
  'license',
  'settings',
  'reports',
  'posts',
  'issues',
  'plugins',
];

/**
 * Views rendered by their own dedicated panel component.
 * The keys of `VIEW_PANELS` in `routes/router.tsx` must cover exactly this list.
 */
export const DEDICATED_PANEL_VIEWS: View[] = [
  'dashboard',
  'text',
  'image',
  'audio',
  'video',
  '3d',
  'inbox',
  'code',
  'agents',
  'workflows',
  'skills',
  'tasks',
  'storage',
  'projects',
  'users',
  'organizations',
  'roles',
];

/**
 * Every routed view must be renderable: either the special project-editor
 * page, an orchestration view, or a dedicated panel view.
 */
export function isViewRouted(view: View): boolean {
  return (
    view === 'project-editor' ||
    ORCHESTRATION_VIEWS.includes(view) ||
    DEDICATED_PANEL_VIEWS.includes(view)
  );
}
