import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAnimatedPresence } from "../useAnimatedPresence";

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("useAnimatedPresence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockReducedMotion(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("bypasses exit delay immediately in Vitest test mode by default", () => {
    const { result, rerender } = renderHook(({ open }) => useAnimatedPresence(open, 220), {
      initialProps: { open: false },
    });

    expect(result.current.mounted).toBe(false);

    rerender({ open: true });
    expect(result.current).toEqual({ mounted: true, state: "open" });

    rerender({ open: false });
    expect(result.current.mounted).toBe(false);
  });

  it("animates enter via double-rAF and exit via timeout when full motion is active", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const { result, rerender } = renderHook(
      ({ open }) => useAnimatedPresence(open, 200, { respectTestMode: false }),
      { initialProps: { open: false } },
    );

    expect(result.current.mounted).toBe(false);

    // Open -> enters in "entering" state until double-rAF fires
    rerender({ open: true });
    expect(result.current).toEqual({ mounted: true, state: "entering" });

    act(() => {
      const first = rafQueue.shift();
      first?.(16);
    });
    expect(result.current).toEqual({ mounted: true, state: "entering" });

    act(() => {
      const second = rafQueue.shift();
      second?.(32);
    });
    expect(result.current).toEqual({ mounted: true, state: "open" });

    // Close -> transitions to "exiting" and stays mounted until exitMs elapses
    rerender({ open: false });
    expect(result.current).toEqual({ mounted: true, state: "exiting" });

    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(result.current).toEqual({ mounted: true, state: "exiting" });

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.mounted).toBe(false);
  });

  it("cancels a pending exit timeout cleanly on rapid true -> false -> true toggle", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const { result, rerender } = renderHook(
      ({ open }) => useAnimatedPresence(open, 220, { respectTestMode: false }),
      { initialProps: { open: true } },
    );

    act(() => {
      rafQueue.shift()?.(16);
      rafQueue.shift()?.(32);
    });
    expect(result.current).toEqual({ mounted: true, state: "open" });

    // Begin closing
    rerender({ open: false });
    expect(result.current).toEqual({ mounted: true, state: "exiting" });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    // Re-open before exit finishes
    rerender({ open: true });
    act(() => {
      rafQueue.shift()?.(16);
      rafQueue.shift()?.(32);
    });
    expect(result.current).toEqual({ mounted: true, state: "open" });

    // Advancing past original exitMs must NOT unmount
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current).toEqual({ mounted: true, state: "open" });
  });

  it("bypasses delays when prefers-reduced-motion: reduce is active", () => {
    mockReducedMotion(true);

    const { result, rerender } = renderHook(
      ({ open }) => useAnimatedPresence(open, 220, { respectTestMode: false }),
      { initialProps: { open: false } },
    );

    rerender({ open: true });
    expect(result.current).toEqual({ mounted: true, state: "open" });

    rerender({ open: false });
    expect(result.current.mounted).toBe(false);
  });
});
