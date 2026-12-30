import { afterEach, describe, expect, it, vi } from "vitest";

import { haptics } from "../haptics";

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe("haptics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("triggers the expected vibration patterns when supported and motion is allowed", () => {
    mockReducedMotion(false);
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrateMock,
      configurable: true,
      writable: true,
    });

    haptics.tap();
    haptics.success();
    haptics.transfer();
    haptics.milestone();

    expect(vibrateMock).toHaveBeenNthCalledWith(1, 8);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, [10, 40, 14]);
    expect(vibrateMock).toHaveBeenNthCalledWith(3, [8, 30, 10]);
    expect(vibrateMock).toHaveBeenNthCalledWith(4, [12, 40, 18, 40, 26]);
  });

  it("no-ops when prefers-reduced-motion: reduce is active", () => {
    mockReducedMotion(true);
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrateMock,
      configurable: true,
      writable: true,
    });

    haptics.tap();
    haptics.success();
    haptics.transfer();
    haptics.milestone();

    expect(vibrateMock).not.toHaveBeenCalled();
  });

  it("safely no-ops when navigator.vibrate is unavailable", () => {
    mockReducedMotion(false);
    Object.defineProperty(navigator, "vibrate", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    expect(() => {
      haptics.tap();
      haptics.success();
      haptics.transfer();
      haptics.milestone();
    }).not.toThrow();
  });
});
