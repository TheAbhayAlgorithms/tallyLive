"use client";

import * as React from "react";

/**
 * Tracks a live 1-second rate-limit cooldown countdown (driven by Retry-After header).
 */
export function useCooldown() {
  const [secondsLeft, setSecondsLeft] = React.useState(0);

  React.useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft > 0]);

  const startFromResponse = React.useCallback((res: Response, fallbackSeconds = 30) => {
    const rawRetry = res.headers.get("Retry-After");
    const parsed = rawRetry ? Number.parseInt(rawRetry, 10) : fallbackSeconds;
    const secs = Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackSeconds;
    setSecondsLeft(secs);
    return secs;
  }, []);

  return { secondsLeft, startFromResponse, isCoolingDown: secondsLeft > 0 };
}
