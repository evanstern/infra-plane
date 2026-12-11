import { useEffect, useState } from "react";

/**
 * The page clock in milliseconds, ticking every second. It is 0 on the server render and on the
 * first client render, and set in an effect, so markup never depends on the time it was drawn at.
 */
export function useNowMs(): number {
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return nowMs;
}
