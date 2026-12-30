import { useEffect, useRef, useState } from "react";

export type PresenceState = "entering" | "open" | "exiting";

export interface AnimatedPresenceOptions {
  /**
   * Internal override for unit tests so the real rAF/timeout lifecycle can be tested
   * even when `import.meta.env.MODE === "test"`.
   */
  respectTestMode?: boolean;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Lightweight Material 3 presence hook that animates overlays/drawers/popovers
 * both in (via double-rAF) and out (via exit timeout) before unmounting.
 *
 * - Rapid `true -> false -> true` toggles cancel any pending exit timeout without unmounting.
 * - Bypasses delays when `prefers-reduced-motion: reduce` is active or in Vitest (`MODE === "test"`).
 */
export function useAnimatedPresence(
  open: boolean,
  exitMs = 220,
  options?: AnimatedPresenceOptions,
): { mounted: boolean; state: PresenceState } {
  const respectTestMode = options?.respectTestMode ?? true;
  const isInstant = () =>
    prefersReducedMotion() || (respectTestMode && import.meta.env.MODE === "test");

  const [mounted, setMounted] = useState<boolean>(open);
  const [state, setState] = useState<PresenceState>(() =>
    open ? (isInstant() ? "open" : "entering") : "exiting",
  );

  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);

  useEffect(() => {
    const clearScheduled = () => {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (raf1Ref.current !== null) {
        cancelAnimationFrame(raf1Ref.current);
        raf1Ref.current = null;
      }
      if (raf2Ref.current !== null) {
        cancelAnimationFrame(raf2Ref.current);
        raf2Ref.current = null;
      }
    };

    clearScheduled();

    if (open) {
      if (isInstant()) {
        setMounted(true);
        setState("open");
        return clearScheduled;
      }

      setMounted(true);
      setState("entering");
      raf1Ref.current = requestAnimationFrame(() => {
        raf1Ref.current = null;
        raf2Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = null;
          setState("open");
        });
      });
    } else if (mounted) {
      if (isInstant() || exitMs <= 0) {
        setState("exiting");
        setMounted(false);
        return clearScheduled;
      }

      setState("exiting");
      exitTimerRef.current = setTimeout(() => {
        exitTimerRef.current = null;
        setMounted(false);
      }, exitMs);
    }

    return clearScheduled;
    // `mounted` is intentionally read to avoid scheduling an exit timer when already unmounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, exitMs, respectTestMode]);

  return { mounted, state };
}
