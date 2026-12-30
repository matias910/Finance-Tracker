import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CelebrationBurst } from "../CelebrationBurst";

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

describe("CelebrationBurst", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not render when inactive", () => {
    mockReducedMotion(false);
    render(<CelebrationBurst active={false} />);
    expect(screen.queryByTestId("celebration-burst-canvas")).not.toBeInTheDocument();
  });

  it("bypasses canvas rendering and calls onComplete immediately under prefers-reduced-motion", () => {
    mockReducedMotion(true);
    const onComplete = vi.fn();
    render(<CelebrationBurst active onComplete={onComplete} />);
    expect(screen.queryByTestId("celebration-burst-canvas")).not.toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("renders canvas when active and cleans up cleanly on unmount", () => {
    mockReducedMotion(false);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      globalAlpha: 1,
      fillStyle: "",
    } as unknown as CanvasRenderingContext2D);
    const { unmount } = render(<CelebrationBurst active />);
    expect(screen.getByTestId("celebration-burst-canvas")).toBeInTheDocument();
    expect(() => unmount()).not.toThrow();
  });
});
