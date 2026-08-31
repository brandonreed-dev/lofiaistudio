import { describe, it, expect } from 'vitest';
import { NAV, VIEW_LABELS, breadcrumbGroupFor } from './navigation';
import { VIEW_LABELS as AppViewLabels, View } from '@/stores';
import { APP_ROUTES, DEDICATED_PANEL_VIEWS, ORCHESTRATION_VIEWS, pathForView, isViewRouted } from '@/routes/routePaths';

describe('Navigation integrity', () => {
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
    const appViews = new Set<string>(
      Object.keys(AppViewLabels) as string[]
    );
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

  it('every route path is unique and maps to a label', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const route of APP_ROUTES) {
      expect(AppViewLabels[route.view]).toBeDefined();
    }
  });

  it('every routed view has a panel mapping', () => {
    for (const route of APP_ROUTES) {
      expect(isViewRouted(route.view)).toBe(true);
    }
    // Sanity: the view that regressed to a dashboard redirect is covered.
    expect(DEDICATED_PANEL_VIEWS).toContain('projects');
    expect(ORCHESTRATION_VIEWS).not.toContain('projects');
  });
});
