import { RouterProvider } from 'react-router-dom';
import { router } from '@/routes/router';

/**
 * The app shell is rendered as a pathless layout route (see `routes/router.tsx`).
 * Navigation state lives in the URL — every view is a real route (`/dashboard`,
 * `/agents`, `/projects/:projectId`, ...) so deep links and back/forward work.
 */
function App() {
  return <RouterProvider router={router} />;
}

export default App;

