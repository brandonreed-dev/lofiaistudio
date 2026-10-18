import type { LucideIcon } from 'lucide-react';
import type { View } from '@/stores';
import {
  Activity,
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
      { view: 'calendar', icon: CalendarDays },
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
      { view: 'agents', icon: Users, badge: '0' },
      { view: 'workflows', icon: Workflow, badge: '0' },
      { view: 'skills', icon: Wrench, badge: '0' },
      { view: 'tasks', icon: Kanban, badge: '0' },
      { view: 'jobs', icon: Clock, badge: '0' },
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
