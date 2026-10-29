import { describe, it, expect } from 'vitest';
import { NAV, breadcrumbGroupFor } from './navigation';
import { VIEW_LABELS as AppViewLabels } from '@/stores';
import { APP_ROUTES, pathForView } from '@/routes/routePaths';

describe('Navigation integrity', () => {
  it('places Tasks in Tools between Calendar and Chat', () => {
    const tools = NAV.find((group) => group.title === 'Tools')!;
    const views = tools.items.map((item) => item.view);

    // The board is a daily planning surface, so it sits with the calendar and
    // directly above Chat rather than in the Manage group it used to live in.
    expect(views.indexOf('tasks')).toBe(views.indexOf('calendar') + 1);
    expect(views.indexOf('text')).toBe(views.indexOf('tasks') + 1);
    expect(NAV.find((group) => group.title === 'Manage')!.items.map((item) => item.view)).not.toContain('tasks');
  });

  it('places Socials in Tools between Inbox and Calendar', () => {
    const tools = NAV.find((group) => group.title === 'Tools')!;
    const views = tools.items.map((item) => item.view);

    // Socials is the audience half of the same correspondence: Inbox is mail you read,
    // Socials is the networks you broadcast to and the comments that come back. It must
    // sit directly between them rather than next to Chat, which is a different thing
    // (a conversation an agent holds).
    expect(views.indexOf('socials')).toBe(views.indexOf('inbox') + 1);
    expect(views.indexOf('calendar')).toBe(views.indexOf('socials') + 1);
  });

  it('every NAV view has a label', () => {
    const allViews = NAV.flatMap((g) => g.items.map((i) => i.view));
    const uniqueViews = new Set(allViews);
    for (const view of uniqueViews) {
      expect(AppViewLabels[view]).toBeDefined();
      expect(typeof AppViewLabels[view]).toBe('string');
      expect(AppViewLabels[view].length).toBeGreaterThan(0);
    }
  });

  it('every NAV view exists in the View type', () => {
    const appViews = new Set<string>(Object.keys(AppViewLabels) as string[]);
    for (const view of NAV.flatMap((g) => g.items.map((i) => i.view))) {
      expect(appViews.has(view)).toBe(true);
    }
  });

  it('NAV has no duplicate view across groups', () => {
    const allViews = NAV.flatMap((g) => g.items.map((i) => i.view));
    const seen = new Set<string>();
    for (const view of allViews) {
      expect(seen.has(view)).toBe(false);
      seen.add(view);
    }
  });

  it('breadcrumbGroupFor returns the group title for each view', () => {
    for (const group of NAV) {
      for (const item of group.items) {
        expect(breadcrumbGroupFor(item.view)).toBe(group.title);
      }
    }
  });

  it('NAV sections have unique titles', () => {
    const titles = NAV.map((g) => g.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('every NAV view resolves to a real route path', () => {
    for (const view of NAV.flatMap((g) => g.items.map((i) => i.view))) {
      expect(pathForView(view)).not.toBe('/');
    }
  });

  it('every route has a unique view and a label', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const route of APP_ROUTES) {
      expect(AppViewLabels[route.view]).toBeDefined();
    }
    // Every view may only be routed once.
    const views = APP_ROUTES.map((r) => r.view);
    expect(new Set(views).size).toBe(views.length);
  });
});
