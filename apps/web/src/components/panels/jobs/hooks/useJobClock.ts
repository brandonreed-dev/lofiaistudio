import { useEffect, useState } from 'react';

/**
 * A clock the panel renders countdowns from.
 *
 * It ticks once a minute — the smallest unit any of these labels shows — so "in 26m" does not
 * sit frozen at the value it had when the panel mounted. Nothing here is a live stream: the run
 * list still only changes when the server is asked for it again, and the tick costs one render a
 * minute.
 */
const TICK_MS = 60_000;

export function useJobClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  return now;
}
