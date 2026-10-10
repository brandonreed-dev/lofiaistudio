import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from '@/routes/router';
import { queryClient } from '@/lib/queryClient';
import { installTransportFetch } from '@/lib/transportFetch';
import './index.css';

/**
 * The app shell is rendered as a pathless layout route (see `routes/router.tsx`).
 * Navigation state lives in the URL — every view is a real route (`/dashboard`,
 * `/agents`, `/projects/:projectId`, ...) so deep links and back/forward work.
 *
 * The transport-token interceptor is installed before the first render so no panel
 * can fire an API request without it (see `lib/transportFetch.ts`).
 *
 * `QueryClientProvider` wraps the router rather than living inside it, so the cache
 * survives navigation and every route reads the same copy of server state.
 */
installTransportFetch();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
