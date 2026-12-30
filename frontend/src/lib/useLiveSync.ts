import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { ApiError, api } from "./api";
import { invalidateFinanceData, queryKeys } from "./queryKeys";

export const LIVE_SYNC_POLL_INTERVAL_MS = 7_000;
export const LIVE_SYNC_IDLE_TIMEOUT_MS = 3 * 60 * 1000;

export interface UseLiveSyncOptions {
  pollIntervalMs?: number;
  idleTimeoutMs?: number;
  enabled?: boolean;
}

/**
 * Lightweight, serverless-sleep-friendly cross-device sync hook (Milestone 5.1).
 *
 * - Checks GET /api/sync-version/ immediately on window focus, tab visibility restore,
 *   and online reconnect.
 * - Polls every 7 seconds ONLY while online, visible, and interacted with in the last 3 minutes.
 * - Pauses completely when hidden, offline, or idle so serverless containers can sleep cleanly.
 * - Stops polling and invalidates auth `me` if the session expires (401/403).
 */
export function useLiveSync(options: UseLiveSyncOptions = {}): void {
  const {
    pollIntervalMs = LIVE_SYNC_POLL_INTERVAL_MS,
    idleTimeoutMs = LIVE_SYNC_IDLE_TIMEOUT_MS,
    enabled = true,
  } = options;

  const queryClient = useQueryClient();
  const lastSeenVersionRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const inFlightRef = useRef<boolean>(false);
  const authExpiredRef = useRef<boolean>(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;
    authExpiredRef.current = false;
    lastActivityRef.current = Date.now();

    const isVisibleAndOnline = (): boolean => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return false;
      }
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return false;
      }
      return true;
    };

    const checkSyncVersion = async (): Promise<void> => {
      if (cancelled || authExpiredRef.current || inFlightRef.current || !isVisibleAndOnline()) {
        return;
      }

      inFlightRef.current = true;
      try {
        const result = await api.syncVersion();
        if (cancelled) {
          return;
        }
        const prev = lastSeenVersionRef.current;
        lastSeenVersionRef.current = result.version;
        if (prev !== null && result.version !== prev) {
          await invalidateFinanceData(queryClient);
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          authExpiredRef.current = true;
          void queryClient.invalidateQueries({ queryKey: queryKeys.me });
        }
        // Silently ignore transient network errors; next wake or poll will retry.
      } finally {
        inFlightRef.current = false;
      }
    };

    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const handleWake = () => {
      if (!isVisibleAndOnline()) {
        return;
      }
      lastActivityRef.current = Date.now();
      void checkSyncVersion();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        handleWake();
      }
    };

    // Seed initial version on mount so the first remote mutation triggers invalidation.
    void checkSyncVersion();

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, markActivity, { passive: true });
    }
    window.addEventListener("focus", handleWake);
    window.addEventListener("online", handleWake);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (authExpiredRef.current || !isVisibleAndOnline()) {
        return;
      }
      if (Date.now() - lastActivityRef.current >= idleTimeoutMs) {
        return;
      }
      void checkSyncVersion();
    }, pollIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, markActivity);
      }
      window.removeEventListener("focus", handleWake);
      window.removeEventListener("online", handleWake);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [enabled, idleTimeoutMs, pollIntervalMs, queryClient]);
}
