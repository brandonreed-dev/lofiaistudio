import { StrictMode, type ComponentProps } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { queryClient } from '@/lib/queryClient';

/** The router type `RouterProvider` accepts; both histories produce one. */
type StudioRouter = ComponentProps<typeof RouterProvider>['router'];

/**
 * The app shell itself: query cache, router and StrictMode.
 *
 * The transport entry is deliberately **not** here. The web entry installs the fetch
 * interceptor, registers the PWA worker and builds a browser router; the Capacitor entry
 * installs the same interceptor, skips the worker (its assets are already local) and
 * builds a hash router after the connect screen. Both render this component, so the app
 * is one implementation rather than two.
 *
 * `router` is required rather than defaulted on purpose: importing the browser router here
 * would construct one in the shell even though the shell passes its own.
 */
export function StudioApp({ router }: { router: StudioRouter }) {
  return (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>
  );
}
