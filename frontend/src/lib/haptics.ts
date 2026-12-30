import { prefersReducedMotion } from "../components/motion/useAnimatedPresence";

function vibrate(pattern: number | number[]): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  if (prefersReducedMotion()) {
    return;
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore vibration errors in restricted browser contexts.
  }
}

/**
 * Lightweight, safe tactile haptics utility for Android PWA & supported browsers.
 * Gracefully no-ops on desktop, iOS Safari, or when `prefers-reduced-motion: reduce` is active.
 */
export const haptics = {
  /** Crisp 8ms micro-tap for segmented toggles, primary actions, and card taps. */
  tap(): void {
    vibrate(8);
  },
  /** Double-pulse cadence for saved transactions / income logged. */
  success(): void {
    vibrate([10, 40, 14]);
  },
  /** Directional pulse for transfers and FX conversions. */
  transfer(): void {
    vibrate([8, 30, 10]);
  },
  /** Celebratory cadence for goal 25% / 50% / 75% / 100% milestones. */
  milestone(): void {
    vibrate([12, 40, 18, 40, 26]);
  },
};
