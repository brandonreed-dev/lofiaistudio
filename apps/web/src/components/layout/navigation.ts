import type { LucideIcon } from 'lucide-react';
import type { View } from '@/stores';
import {
  Activity,
  AtSign,
  Boxes,
  Box,
  CalendarDays,
  Clock,
  Code,
  CreditCard,
  Database,
  FolderKanban,
  Image as ImageIcon,
  Kanban,
  KeyRound,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Music,
  Server,
  Settings,
  Users,
  Video,
  Workflow,
  Wrench,
} from 'lucide-react';

export type NavItem = {
  view: View;
  icon: LucideIcon;
  badge?: string;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

export const NAV: NavGroup[] = [
  {
    title: 'Workspace',
    items: [
      { view: 'dashboard', icon: LayoutDashboard },
      { view: 'activity', icon: Activity },
    ],
  },
  {
    title: 'Tools',
    items: [
      { view: 'inbox', icon: Mail },
      // Socials sits directly under Inbox and above Calendar: it is the audience half
      // of the same correspondence. Inbox is mail you read; Socials is the networks you
      // broadcast to and the comments/DMs that come back. A channel (Chat) is neither —
      // that is a conversation an agent holds, not an audience you publish to.
      { view: 'socials', icon: AtSign },
      { view: 'calendar', icon: CalendarDays },
      // Tasks sits directly under Calendar and above Chat: the board is a daily
      // planning surface, so it belongs with the calendar rather than the
      // Manage group it used to live in.
      { view: 'tasks', icon: Kanban },
      { view: 'text', icon: MessageSquare },
      { view: 'image', icon: ImageIcon },
      { view: 'audio', icon: Music },
      { view: 'video', icon: Video },
      { view: '3d', icon: Box },
      { view: 'code', icon: Code },
    ],
  },
  {
    title: 'Manage',
    items: [
      { view: 'agents', icon: Users },
      { view: 'workflows', icon: Workflow },
      { view: 'skills', icon: Wrench },
      { view: 'jobs', icon: Clock },
      { view: 'projects', icon: FolderKanban },
      { view: 'servers', icon: Server },
      { view: 'models', icon: Boxes },
      { view: 'storage', icon: Database },
      { view: 'integrations', icon: KeyRound },
    ],
  },
  {
    title: 'Admin',
    items: [
      { view: 'settings', icon: Settings },
      { view: 'users', icon: Users },
      { view: 'license', icon: CreditCard },
    ],
  },
];

export function breadcrumbGroupFor(activeView: View): string {
  // Derived from NAV membership so the breadcrumb can never drift from the
  // sidebar groups (previously this was a hardcoded list that had stale
  // entries like 'reporting' and 'socials').
  const group = NAV.find((candidate) => candidate.items.some((item) => item.view === activeView));
  return group?.title ?? 'Workspace';
}
