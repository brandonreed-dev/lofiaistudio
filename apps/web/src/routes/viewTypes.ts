import type { Modality } from '@lofiaistudio/shared';

/**
 * Navigation-level workspace views. This is a routing concern (the URL is the
 * single source of truth for navigation — see `routes/router.tsx`), so it lives
 * beside the router rather than inside `appStore`.
 */
export type View =
  | 'dashboard'
  | 'agents'
  | 'workflows'
  | 'skills'
  | 'tasks'
  | 'jobs'
  | 'calendar'
  | 'servers'
  | 'models'
  | 'storage'
  | 'projects'
  | 'project-editor'
  | 'organizations'
  | 'users'
  | 'roles'
  | 'integrations'
  | 'activity'
  | 'license'
  | 'settings'
  | 'code'
  | 'inbox'
  | 'socials'
  | 'reports'
  | 'plugins'
  | 'chat'
  | 'posts'
  | 'issues'
  | Modality;

export const VIEW_LABELS: Record<View, string> = {
  dashboard: 'Dashboard',
  chat: 'Chat',
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  '3d': '3D Models',
  text: 'Chat',
  agents: 'Agents',
  workflows: 'Workflows',
  skills: 'Skills',
  tasks: 'Tasks',
  jobs: 'Jobs',
  calendar: 'Calendar',
  servers: 'Servers',
  models: 'Models',
  storage: 'Storage',
  projects: 'Projects',
  'project-editor': 'Project Editor',
  organizations: 'Organizations',
  users: 'Users',
  roles: 'Roles',
  integrations: 'Integrations',
  activity: 'Activity',
  license: 'License',
  settings: 'Settings',
  code: 'Code',
  inbox: 'Inbox',
  socials: 'Socials',
  reports: 'Reports',
  plugins: 'Plugins',
  posts: 'Posts',
  issues: 'Issues',
};
