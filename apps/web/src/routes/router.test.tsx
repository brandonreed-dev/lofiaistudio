import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { APP_ROUTES, pathForView } from './routePaths';
import { router, useActiveView, type AppRouteHandle } from './router';
import { useAuthStore } from '@/stores/authStore';

/**
 * The route table.
 *
 * This is the contract between a URL and a panel: every `APP_ROUTES` entry has to resolve to one,
 * `/roles` has to keep landing on the Users panel's Roles tab, and an unknown path has to fall back
 * to the dashboard rather than render nothing. The module also validates itself on import — a routed
 * view with no page throws immediately — which is why these assertions read the built table rather
 * than re-deriving it.
 */
/** Every path the root route declares, as react-router stores it. */
function declaredPaths(): string[] {
  const root = router.routes.find((route) => route.path === '/');
  return (root?.children ?? []).map((child) => child.path ?? '');
}

describe('the app router', () => {
  it('declares a child route for every view in APP_ROUTES', () => {
    const paths = declaredPaths();

    for (const def of APP_ROUTES) {
      expect(paths).toContain(def.path);
    }
  });

  it('attaches the view as a route handle, which the topbar reads via useMatches', () => {
    const root = router.routes.find((route) => route.path === '/');
    const handles = (root?.children ?? [])
      .map((child) => child.handle as AppRouteHandle | undefined)
      .filter((handle): handle is AppRouteHandle => Boolean(handle));

    expect(handles.map((handle) => handle.view).sort()).toEqual(APP_ROUTES.map((def) => def.view).sort());
  });

  it('falls back to the dashboard for an unknown path', () => {
    expect(declaredPaths()).toContain('*');
  });

  it('serves the sign-in page outside the app shell', () => {
    // `/login` is a sibling of the shell, so an unauthenticated visitor never mounts the layout.
    const login = router.routes.find((route) => route.path === '/login');
    expect(login).toBeDefined();
    expect(login?.element).toBeTruthy();
  });
});

describe('useActiveView', () => {
  /** Render the hook under a router at `path` and report what it derived. */
  function activeViewAt(path: string): string | null {
    let view: string | null = null;
    function Probe() {
      view = useActiveView();
      return null;
    }
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    return view;
  }

  it('derives the view from the URL, not from navigation state', () => {
    expect(activeViewAt('/image')).toBe('image');
    expect(activeViewAt('/users?tab=roles')).toBe('users');
  });

  it('reads the root as the dashboard', () => {
    expect(activeViewAt('/')).toBe('dashboard');
  });

  it('answers null for a path that is not a view', () => {
    expect(activeViewAt('/not-a-view')).toBeNull();
  });
});

describe('pathForView', () => {
  it('round-trips every view through its own path', () => {
    for (const def of APP_ROUTES) {
      expect(pathForView(def.view)).toBe(`/${def.path}`);
    }
  });
});

/**
 * The auth gate and the view→page switch, rendered rather than inspected.
 *
 * `RequireAuth` is the one decision in this file that can hurt: when auth is enforced it must bounce
 * an anonymous visitor to `/login`, and it must keep the app open when the server has not enabled
 * auth at all (local-first). The pages are stubbed because each panel is covered by its own suite;
 * what is under test here is which one gets mounted.
 */
// The real shell renders `<Suspense><Outlet /></Suspense>`; the stand-in has to do the same or the
// lazy page never mounts inside it.
vi.mock('@/components/layout/Layout', async () => {
  const { Suspense } = await import('react');
  const { Outlet } = await import('react-router-dom');
  return {
    Layout: () => (
      <div>
        shell
        <Suspense fallback={<div>panel loading</div>}>
          <Outlet />
        </Suspense>
      </div>
    ),
  };
});
vi.mock('@/components/panels/auth/AuthPage', () => ({ AuthPage: () => <div>sign-in</div> }));
vi.mock('@/components/panels/dashboard/DashboardPanel', () => ({ DashboardPanel: () => <div>dashboard page</div> }));
vi.mock('@/components/panels/code/CodePanel', () => ({ CodePanel: () => <div>code page</div> }));
vi.mock('@/components/panels/users/UsersPanel', () => ({ UsersPanel: () => <div>users page</div> }));

describe('the app shell', () => {
  async function visit(path: string) {
    await router.navigate(path);
    return render(<RouterProvider router={router} />);
  }

  it('keeps the app open when the server has not enabled auth', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: false, hasUsers: true } as never,
      load: vi.fn(),
    });

    await visit('/dashboard');

    expect(await screen.findByText('shell')).toBeTruthy();
  });

  it('sends a fresh install to the owner setup even before auth is enabled', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: false, hasUsers: false } as never,
      load: vi.fn(),
    });

    await visit('/dashboard');

    expect(await screen.findByText('sign-in')).toBeTruthy();
  });

  it('bounces an anonymous visitor to the sign-in page when auth is enforced', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: true, hasUsers: true } as never,
      load: vi.fn(),
    });

    await visit('/dashboard');

    expect(await screen.findByText('sign-in')).toBeTruthy();
    expect(screen.queryByText('shell')).toBeNull();
  });

  it('shows the boot placeholder until the status check finishes', async () => {
    useAuthStore.setState({ initialized: false, user: null, status: null, load: vi.fn(async () => {}) });

    await visit('/dashboard');

    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('loads the page that belongs to the current view', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: false, hasUsers: true } as never,
      load: vi.fn(),
    });

    const code = await visit('/code');
    expect(await screen.findByText('code page')).toBeTruthy();
    code.unmount();

    const users = await visit('/users');
    expect(await screen.findByText('users page')).toBeTruthy();
    users.unmount();
  });

  it('sends /roles to the Users panel with its Roles tab selected', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: false, hasUsers: true } as never,
      load: vi.fn(),
    });

    await visit('/roles');

    expect(await screen.findByText('users page')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/users');
    expect(router.state.location.search).toBe('?tab=roles');
  });

  it('falls back to the dashboard for a URL that is not a view', async () => {
    useAuthStore.setState({
      initialized: true,
      user: null,
      status: { enabled: false, hasUsers: true } as never,
      load: vi.fn(),
    });

    await visit('/nope/nope');

    expect(await screen.findByText('dashboard page')).toBeTruthy();
  });
});
