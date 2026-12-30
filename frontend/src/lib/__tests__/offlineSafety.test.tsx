import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/layout/AppShell";
import { AccountsPage } from "../../features/accounts/AccountsPage";
import { GoalsPage } from "../../features/goals/GoalsPage";
import { TransactionsPage } from "../../features/transactions/TransactionsPage";
import { ApiError, apiFetch } from "../api";
import { API_READONLY_CACHE_NAME } from "../pwa";

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

describe("Offline read-only safety (ADR-001 #10)", () => {
  afterEach(() => {
    setNavigatorOnline(true);
    vi.restoreAllMocks();
  });

  it("blocks non-GET requests in apiFetch when offline without calling fetch", async () => {
    setNavigatorOnline(false);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(
      apiFetch("/api/transactions/", { method: "POST", body: { amount: "100.00" } }),
    ).rejects.toThrow(ApiError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("clears api-readonly-cache when API returns 401 Unauthorized", async () => {
    setNavigatorOnline(true);
    const deleteMock = vi.fn().mockResolvedValue(true);
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: { delete: deleteMock },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "Authentication credentials were not provided." }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(apiFetch("/api/dashboard/")).rejects.toThrow(ApiError);
    expect(deleteMock).toHaveBeenCalledWith(API_READONLY_CACHE_NAME);
  });

  it("shows offline banner and disables Quick-Log FAB, Logout, and management write controls when offline", async () => {
    setNavigatorOnline(false);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/auth/me/")) {
        return new Response(JSON.stringify({ authenticated: true, username: "owner", email: "" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/transactions/categories/")) {
        return new Response(JSON.stringify({ expense: ["Food"], income: ["Salary"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/transactions/")) {
        return new Response(JSON.stringify({ count: 0, next: null, previous: null, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/accounts/") || url.includes("/api/goals/")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/fx/current/")) {
        return new Response(
          JSON.stringify({
            pair: "USD/COP",
            rate: "3500.000000",
            observed_at: "2026-12-29T00:00:00Z",
            source: "open_er_api",
            is_manual_override: false,
            is_stale: false,
            ttl_seconds: 14400,
            last_error: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 404 });
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, networkMode: "always" } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/transactions"]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/accounts" element={<AccountsPage />} />
              <Route path="/goals" element={<GoalsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/offline — read-only mode/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /quick log transaction/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /export data/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /logout/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /new transaction/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /fx transfer/i })).toBeDisabled();

    // Verify reactive recovery when coming back online
    act(() => {
      setNavigatorOnline(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/offline — read-only mode/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /quick log transaction/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /export data/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /new transaction/i })).toBeEnabled();
  });
});
