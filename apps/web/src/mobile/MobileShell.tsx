import { useMemo, useState } from 'react';
import { StudioApp } from '@/StudioApp';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { createStudioRouter } from '@/routes/router';
import { ConnectCard } from './parts/ConnectCard';
import { ConnectionBanner } from './ConnectionBanner';

/**
 * The app after the gate: the same `StudioApp`, with a **hash** router.
 *
 * This child is mounted only once a Studio is connected, so `createStudioRouter` runs
 * after the connect screen has set the starting hash. Creating it in the root would capture
 * the pre-connect hash and make the initial route wrong.
 */
function ConnectedStudioApp() {
  const router = useMemo(() => createStudioRouter('hash'), []);
  return (
    <>
      {/* Above the Studio's own UI: an unreachable Studio outranks whatever panel is open. */}
      <ConnectionBanner />
      <StudioApp router={router} />
    </>
  );
}

/**
 * The packaged app's root: connect first, then the Studio's own UI.
 *
 * A stored origin skips the gate on the next launch. The credential is restored by
 * `bootstrapMobileShell` before this renders, so the router's auth gate sees it.
 */
export function MobileShell() {
  const [connected, setConnected] = useState(() => Boolean(getStudioOrigin()));

  if (!connected) return <ConnectCard onConnected={() => setConnected(true)} />;
  return <ConnectedStudioApp />;
}
