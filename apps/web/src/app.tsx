import ReactDOM from 'react-dom/client';
import { StudioApp } from '@/StudioApp';
import { router } from '@/routes/router';
import { installTransportFetch } from '@/lib/transportFetch';
import { registerServiceWorker } from '@/lib/pwa';
import './index.css';
// ReactFlow's own stylesheet. It has to be loaded with the shell, not from a
// panel: the panels are lazy routes, so a per-panel import only takes effect once
// *that* chunk has been visited. Before this lived here, no shell module imported
// it — only an unused shared editor did — so the Workflows and Projects graph
// editors rendered `<ReactFlow>` with no library CSS at all: unstyled
// minimap/controls in the flow, and nodes laid out in normal flow where they could
// not be dragged or clicked.
import '@xyflow/react/dist/style.css';

/**
 * The web/PWA entry point.
 *
 * The app shell is rendered as a pathless layout route (see `routes/router.tsx`).
 * Navigation state lives in the URL — every view is a real route (`/dashboard`,
 * `/agents`, `/projects/:projectId`, ...) so deep links and back/forward work.
 *
 * The transport-token interceptor is installed before the first render so no panel
 * can fire an API request without it (see `lib/transportFetch.ts`). The same module
 * also aims requests at a configured Studio origin, but the web build has none, so it
 * behaves exactly as it always did.
 *
 * `StudioApp` wraps the router in the query provider, so the cache survives navigation
 * and every route reads the same copy of server state.
 */
installTransportFetch();
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(<StudioApp router={router} />);
