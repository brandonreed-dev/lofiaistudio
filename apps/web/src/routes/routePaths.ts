import type { View } from '@/stores';

/**
 * Single source of truth for the app's URL structure.
 *
 * Each entry maps a URL path to the `View` it renders, plus the page subtitle
 * shown in the page header. This table is consumed by:
 *  - the router (`routes/router.tsx`), which attaches a lazy page component
 *  - the sidebar / any programmatic navigation via `pathForView()`
 *  - `useActiveView()` to derive the current view from the URL
 *
 * The URL is the source of truth for navigation — there is no `activeView`
 * state in the app store.
 */
export interface AppRouteDef {
  /** Path relative to the app root, without leading or trailing slash. */
  path: string;
  view: View;
  /** Subtitle rendered beneath the page title. */
  subtitle: string;
}

export const APP_ROUTES: AppRouteDef[] = [
  { path: 'dashboard', view: 'dashboard', subtitle: 'Your workspace at a glance' },
  { path: 'text', view: 'text', subtitle: 'Chat, agents and multi-agent group conversations' },
  { path: 'image', view: 'image', subtitle: 'Image generation and editing' },
  { path: 'audio', view: 'audio', subtitle: 'Audio generation and transcription' },
  { path: 'video', view: 'video', subtitle: 'Video generation' },
  { path: '3d', view: '3d', subtitle: '3D model viewing and generation' },
  { path: 'inbox', view: 'inbox', subtitle: 'Notifications and messages' },
  {
    path: 'socials',
    view: 'socials',
    subtitle: 'Connected networks, scheduled posts and inbound audience',
  },
  { path: 'code', view: 'code', subtitle: 'Code assistance and review' },
  { path: 'agents', view: 'agents', subtitle: 'Manage your AI agents' },
  { path: 'workflows', view: 'workflows', subtitle: 'Automate multi-step tasks' },
  { path: 'skills', view: 'skills', subtitle: 'Extend agent capabilities' },
  { path: 'tasks', view: 'tasks', subtitle: 'Board, list and everything in flight' },
  { path: 'jobs', view: 'jobs', subtitle: 'Scheduled and triggered runs' },
  { path: 'calendar', view: 'calendar', subtitle: 'Meetings, deadlines and scheduled runs' },
  { path: 'storage', view: 'storage', subtitle: 'Local storage and assets' },
  { path: 'projects', view: 'projects', subtitle: 'Organize your creative work' },
  { path: 'projects/:projectId', view: 'project-editor', subtitle: 'Project editor' },
  { path: 'users', view: 'users', subtitle: 'Accounts and access' },
  { path: 'organizations', view: 'organizations', subtitle: 'Organizations and teams' },
  { path: 'roles', view: 'roles', subtitle: 'Role and permission management' },
  { path: 'servers', view: 'servers', subtitle: 'Runtime connections and status' },
  { path: 'models', view: 'models', subtitle: 'Available AI models across runtimes' },
  { path: 'activity', view: 'activity', subtitle: 'Logging and observability across every tool, model and agent' },
  { path: 'integrations', view: 'integrations', subtitle: 'Third-party service connections' },
  {
    path: 'license',
    view: 'license',
    subtitle: 'Licence terms, what this build includes, and how to support the project',
  },
  { path: 'settings', view: 'settings', subtitle: 'Configure runtimes, defaults, and preferences' },
  { path: 'reports', view: 'reports', subtitle: 'Coming Soon' },
  { path: 'posts', view: 'posts', subtitle: 'Coming Soon' },
  { path: 'issues', view: 'issues', subtitle: 'Coming Soon' },
  { path: 'plugins', view: 'plugins', subtitle: 'Coming Soon' },
];

/** Absolute URL path for a view, e.g. `pathForView('dashboard')` → `/dashboard`. */
export function pathForView(view: View): string {
  const route = APP_ROUTES.find((entry) => entry.view === view);
  return route ? `/${route.path}` : '/';
}
