import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from '@/routes/router';
import { installTransportFetch } from '@/lib/transportFetch';
import './index.css';

/**
 * The app shell is rendered as a pathless layout route (see `routes/router.tsx`).
 * Navigation state lives in the URL — every view is a real route (`/dashboard`,
 * `/agents`, `/projects/:projectId`, ...) so deep links and back/forward work.
 *
 * The transport-token interceptor is installed before the first render so no panel
 * can fire an API request without it (see `lib/transportFetch.ts`).
 */
installTransportFetch();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>
);