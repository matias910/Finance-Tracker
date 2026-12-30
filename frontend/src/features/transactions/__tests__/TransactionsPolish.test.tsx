import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import { TransactionsPage } from "../TransactionsPage";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function mockTransactionsApi() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/transactions/categories/")) {
      return new Response(JSON.stringify({ expense: ["Food", "Travel"], income: ["Salary"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/transactions/")) {
      return new Response(
        JSON.stringify({
          count: 0,
          next: null,
          previous: null,
          results: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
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
}

function renderTransactions(initialUrl = "/transactions") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppSettingsProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialUrl]}>
          <TransactionsPage />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>
    </AppSettingsProvider>,
  );
}

describe("TransactionsPage — Quick Filter Chips & URL Pre-Filtering (M6.9)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("pre-populates category and type from URL params, sends them to API, and clears URL on reset", async () => {
    const fetchSpy = mockTransactionsApi();
    renderTransactions("/transactions?category=Food&type=Expense");

    // Initial API call includes both category=Food and transaction_type=Expense
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/transactions\/.*transaction_type=Expense.*category=Food/),
        expect.anything(),
      );
    });

    // Active category chip & Expenses quick chip are both active
    const expensesChip = screen.getByRole("button", { name: /^expenses$/i });
    expect(expensesChip).toHaveAttribute("aria-pressed", "true");
    const catChip = screen.getByRole("button", { name: /clear category filter food/i });
    expect(catChip).toBeInTheDocument();

    // Dismissing category chip removes category from URL while keeping type=Expense
    const user = userEvent.setup();
    await user.click(catChip);
    expect(
      screen.queryByRole("button", { name: /clear category filter food/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("location-search")).toHaveTextContent("?type=Expense");

    // Clicking All clears all filters and URL query params
    await user.click(screen.getByRole("button", { name: /^all$/i }));
    expect(screen.getByTestId("location-search")).toHaveTextContent("");
    expect(screen.getByRole("button", { name: /^all$/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("toggles USD chip orthogonally alongside Expenses / Income / Transfers chips", async () => {
    const fetchSpy = mockTransactionsApi();
    renderTransactions("/transactions");

    const user = userEvent.setup();
    const expensesChip = await screen.findByRole("button", { name: /^expenses$/i });
    const usdChip = screen.getByRole("button", { name: /^usd$/i });

    await user.click(expensesChip);
    await user.click(usdChip);

    expect(expensesChip).toHaveAttribute("aria-pressed", "true");
    expect(usdChip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("location-search")).toHaveTextContent("?type=Expense&currency=USD");

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/transactions\/.*transaction_type=Expense.*currency=USD/),
        expect.anything(),
      );
    });

    // Clicking USD again clears only currency while preserving Expenses
    await user.click(usdChip);
    expect(usdChip).toHaveAttribute("aria-pressed", "false");
    expect(expensesChip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("location-search")).toHaveTextContent("?type=Expense");
  });
});
