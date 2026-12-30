import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Collapsible } from "../Collapsible";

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

describe("Collapsible", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockReducedMotion(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("mounts when open and unmounts immediately when closed in test mode", () => {
    const { rerender } = render(
      <Collapsible open={false}>
        <p>Filter body</p>
      </Collapsible>,
    );

    expect(screen.queryByText("Filter body")).not.toBeInTheDocument();

    rerender(
      <Collapsible open={true}>
        <p>Filter body</p>
      </Collapsible>,
    );

    const content = screen.getByText("Filter body");
    expect(content).toBeInTheDocument();
    const gridWrapper = content.parentElement?.parentElement;
    expect(gridWrapper).toHaveAttribute("aria-hidden", "false");
    expect(gridWrapper?.className).toContain("grid-rows-[1fr]");

    rerender(
      <Collapsible open={false}>
        <p>Filter body</p>
      </Collapsible>,
    );

    expect(screen.queryByText("Filter body")).not.toBeInTheDocument();
  });

  it("applies pointer-events-none and collapsed grid rows while exiting, then unmounts", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const { rerender } = render(
      <Collapsible open={true} durationMs={180} presenceOptions={{ respectTestMode: false }}>
        <p>Accordion content</p>
      </Collapsible>,
    );

    act(() => {
      rafQueue.shift()?.(16);
      rafQueue.shift()?.(32);
    });

    const content = screen.getByText("Accordion content");
    const gridWrapper = content.parentElement?.parentElement;
    expect(gridWrapper).toHaveAttribute("data-state", "open");
    expect(gridWrapper?.className).toContain("grid-rows-[1fr]");

    rerender(
      <Collapsible open={false} durationMs={180} presenceOptions={{ respectTestMode: false }}>
        <p>Accordion content</p>
      </Collapsible>,
    );

    expect(gridWrapper).toHaveAttribute("data-state", "exiting");
    expect(gridWrapper).toHaveAttribute("aria-hidden", "true");
    expect(gridWrapper?.className).toContain("grid-rows-[0fr]");
    expect(gridWrapper?.className).toContain("pointer-events-none");

    act(() => {
      vi.advanceTimersByTime(180);
    });

    expect(screen.queryByText("Accordion content")).not.toBeInTheDocument();
  });
});
