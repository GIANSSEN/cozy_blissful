import { useCallback, useEffect, useRef, useState } from 'react';
import API, { BOOKINGS_CHANGED_EVENT } from '../api/axios';

/**
 * Sidebar badge counts, e.g. { pendingBookings: 3, lowStock: 0 }.
 *
 * - polls `endpoint` every `intervalMs` (default 60 s)
 * - pauses while the browser tab is hidden and refreshes as soon as it is visible again
 * - refreshes immediately after any booking change (BOOKINGS_CHANGED_EVENT from api/axios.js)
 *
 * Errors are ignored: a badge simply keeps its last value.
 */
export default function useNavCounts(endpoint, { enabled = true, intervalMs = 60000 } = {}) {
  const [counts, setCounts] = useState({});
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled || inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await API.get(endpoint, { skipCache: true });
      if (res?.data && typeof res.data === 'object') setCounts(res.data);
    } catch {
      /* keep the last known counts */
    } finally {
      inFlight.current = false;
    }
  }, [endpoint, enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    const start = () => {
      if (timer === null) timer = window.setInterval(refresh, intervalMs);
    };
    const stop = () => {
      if (timer !== null) { window.clearInterval(timer); timer = null; }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') { refresh(); start(); } else { stop(); }
    };

    if (document.visibilityState === 'visible') { refresh(); start(); }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(BOOKINGS_CHANGED_EVENT, refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(BOOKINGS_CHANGED_EVENT, refresh);
    };
  }, [enabled, intervalMs, refresh]);

  return { counts, refresh };
}
