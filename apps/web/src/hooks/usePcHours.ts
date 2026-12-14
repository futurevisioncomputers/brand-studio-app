import { useEffect, useState } from 'react';
import { insidePcHoursIst } from '@brand-studio/shared';

/**
 * Final review: whether it is inside PC hours (11:00-20:00 IST) now, re-checked every minute, so an effect that
 * waits for PC hours runs when 11:00 comes even if nothing else changes.
 */
export function usePcHoursIst(intervalMs = 60_000): boolean {
  const [inHours, setInHours] = useState(() => insidePcHoursIst());
  useEffect(() => {
    const t = window.setInterval(() => setInHours(insidePcHoursIst()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return inHours;
}
