import { useEffect, useState } from "react";
import { computeLiveSla } from "../utils/slaLiveClock";

/**
 * Live SLA figures advanced in the browser between server refreshes.
 *
 * @param {object|null} sla Snapshot from GET /tickets/:id/sla.
 * @param {number|null} [receivedAt] Browser time (ms) the snapshot arrived.
 *   Without it the snapshot's calculated_at is used.
 * @returns {ReturnType<typeof computeLiveSla>}
 */
export function useSlaLiveClock(sla, receivedAt = null) {
  const [now, setNow] = useState(() => Date.now());

  // `now` may predate a fresh snapshot; computeLiveSla then adds nothing.
  const live = computeLiveSla(sla, { receivedAt, now });
  const ticking = Boolean(live?.ticking);

  useEffect(() => {
    if (!ticking) {
      return undefined;
    }

    const timer = window.setInterval(() => setNow(Date.now()), 1000);

    return () => window.clearInterval(timer);
  }, [ticking, receivedAt]);

  return live;
}

export default useSlaLiveClock;
