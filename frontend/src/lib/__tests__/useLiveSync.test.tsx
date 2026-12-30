import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "../queryKeys";
import { LIVE_SYNC_IDLE_TIMEOUT_MS, LIVE_SYNC_POLL_INTERVAL_MS, useLiveSync } from "../useLiveSync";

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
}

function LiveSyncHarness() {
  useLiveSync();
  return null;
}

describe("useLiveSync (Milestone 5.1)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setOnline(true);
    setVisibility("visible");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setOnline(true);
    setVisibility("visible");
  });

  it("polls every 7s while active and invalidates finance queries when version changes", async () => {
    let serverVersion = 10;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ version: serverVersion }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <LiveSyncHarness />
      </QueryClientProvider>,
    );

    // Initial mount seeds version=10 without invalidating
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Next 7s tick with same version -> no invalidation
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Remote mutation bumps version to 11 -> next 7s tick invalidates all finance keys
    serverVersion = 11;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(invalidatedKeys).toContainEqual(queryKeys.dashboardAll);
    expect(invalidatedKeys).toContainEqual(queryKeys.transactionsAll);
    expect(invalidatedKeys).toContainEqual(queryKeys.accounts);
    expect(invalidatedKeys).toContainEqual(queryKeys.goals);
    expect(invalidatedKeys).toContainEqual(queryKeys.fx);
    expect(invalidatedKeys).toContainEqual(queryKeys.health);
  });

  it("pauses polling when tab is hidden or user is idle > 3 min, and checks immediately on wake", async () => {
    let serverVersion = 1;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ version: serverVersion }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <LiveSyncHarness />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Hide tab -> polling must pause completely
    setVisibility("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS * 3);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Return to tab with bumped server version -> immediate check + invalidation
    serverVersion = 2;
    setVisibility("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenCalled();

    // Advance past 3-minute idle timeout without user interaction -> polling must stop
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_IDLE_TIMEOUT_MS + LIVE_SYNC_POLL_INTERVAL_MS);
    });
    const callsAtIdle = fetchSpy.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS * 4);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(callsAtIdle);

    // User interacts again -> next 7s poll resumes
    await act(async () => {
      window.dispatchEvent(new Event("pointerdown"));
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(callsAtIdle + 1);
  });

  it("stops polling and invalidates auth me query cleanly when session expires (401)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "Authentication credentials were not provided." }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    render(
      <QueryClientProvider client={qc}>
        <LiveSyncHarness />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.me });

    // Subsequent intervals and focus events must NOT keep polling after 401
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(LIVE_SYNC_POLL_INTERVAL_MS * 3);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
