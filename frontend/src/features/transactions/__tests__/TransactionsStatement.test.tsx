import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import type { TransactionListResponse } from "../../../lib/types";
import { TransactionsPage } from "../TransactionsPage";

const STATEMENT_FIXTURE: TransactionListResponse = {
  count: 4,
  next: null,
  previous: null,
  daily_summaries: {
    "2026-12-28": { cop_net: "80000.00", usd_net: "-9.99" },
    "2026-12-27": { cop_net: null, usd_net: null },
  },
  results: [
    {
      id: 1,
      date: "2026-12-28",
      transaction_type: "Expense",
      from_account: 1,
      from_account_name: "Nu Main",
      to_account: null,
      to_account_name: null,
      category: "Food",
      description: "Coffee & Pastry",
      amount: "20000.00",
      currency: "COP",
      goal: null,
      goal_name: null,
      fx_rate: null,
      fx_rate_is_locked: false,
      cop_equivalent: "20000.00",
      transfer_id: "",
      created_at: "2026-12-28T10:00:00Z",
      updated_at: "2026-12-28T10:00:00Z",
    },
    {
      id: 2,
      date: "2026-12-28",
      transaction_type: "Income",
      from_account: null,
      from_account_name: null,
      to_account: 1,
      to_account_name: "Nu Main",
      category: "Freelance",
      description: "Consulting Deposit",
      amount: "100000.00",
      currency: "COP",
      goal: 3,
      goal_name: "Europe Trip",
      fx_rate: null,
      fx_rate_is_locked: false,
      cop_equivalent: "100000.00",
      transfer_id: "",
      created_at: "2026-12-28T09:00:00Z",
      updated_at: "2026-12-28T09:00:00Z",
    },
    {
      id: 3,
      date: "2026-12-28",
      transaction_type: "Expense",
      from_account: 2,
      from_account_name: "Arq USD",
      to_account: null,
      to_account_name: null,
      category: "Software",
      description: "Cloud Storage",
      amount: "9.99",
      currency: "USD",
      goal: null,
      goal_name: null,
      fx_rate: "4000.000000",
      fx_rate_is_locked: true,
      cop_equivalent: "39960.00",
      transfer_id: "",
      created_at: "2026-12-28T08:00:00Z",
      updated_at: "2026-12-28T08:00:00Z",
    },
    {
      id: 4,
      date: "2026-12-27",
      transaction_type: "Transfer",
      from_account: 1,
      from_account_name: "Nu Main",
      to_account: 3,
      to_account_name: "PiBank",
      category: "",
      description: "Monthly Vault Move",
      amount: "500000.00",
      currency: "COP",
      goal: null,
      goal_name: null,
      fx_rate: null,
      fx_rate_is_locked: false,
      cop_equivalent: "500000.00",
      transfer_id: "FX-009",
      created_at: "2026-12-27T12:00:00Z",
      updated_at: "2026-12-27T12:00:00Z",
    },
  ],
};

function mockApi(payload: TransactionListResponse = STATEMENT_FIXTURE) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/transactions/categories/")) {
      return new Response(
        JSON.stringify({ expense: ["Food", "Software"], income: ["Freelance"] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/transactions/")) {
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/scheduled/")) {
      return new Response(
        JSON.stringify({ rules: [], pending_occurrences: [], pending_count: 0 }),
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
          rate: "4000.000000",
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

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppSettingsProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/transactions"]}>
          <TransactionsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </AppSettingsProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("V2 M7.3 Transactions Statement Feed & Receipt Inspector", () => {
  it("groups by date into separate day cards with tinted daily net pills and omits transfer-only day net", async () => {
    mockApi();
    renderPage();

    const dec28Card = await screen.findByTestId("statement-group-2026-12-28");
    const dec27Card = screen.getByTestId("statement-group-2026-12-27");
    expect(dec28Card).toHaveClass("rounded-3xl", "glass-surface");
    expect(dec27Card).toHaveClass("rounded-3xl", "glass-surface");
    expect(within(dec28Card).getByText("DEC 28")).toBeInTheDocument();
    expect(within(dec28Card).getByText(/MONDAY/)).toBeInTheDocument();
    expect(within(dec27Card).getByText("DEC 27")).toBeInTheDocument();
    expect(within(dec27Card).getByText(/SUNDAY/)).toBeInTheDocument();

    const mixedNet = screen.getByTestId("daily-net-2026-12-28");
    expect(within(mixedNet).getByText("Net")).toBeInTheDocument();
    const copPill = within(mixedNet).getByText("+$80,000");
    const usdPill = within(mixedNet).getByText("-US$9.99");
    expect(copPill).toHaveClass("rounded-full", "bg-positive-soft", "text-positive");
    expect(usdPill).toHaveClass("rounded-full", "bg-expense-soft", "text-expense");

    // Transfer-only day (cop_net: null, usd_net: null) renders no daily net badge or Net label
    expect(screen.queryByTestId("daily-net-2026-12-27")).not.toBeInTheDocument();
  });

  it("masks daily net balances and receipt amounts in Discreet Mode", async () => {
    localStorage.setItem("ft:discreet", "true");
    mockApi();
    renderPage();

    const mixedNet = await screen.findByTestId("daily-net-2026-12-28");
    expect(within(mixedNet).getAllByText("••••••")).toHaveLength(2);

    const inspector = screen.getByTestId("transaction-receipt-inspector");
    expect(within(inspector).getAllByText("••••••").length).toBeGreaterThan(0);
  });

  it("updates Receipt Inspector on selection with conditional metadata rows and Edit/Delete actions", async () => {
    mockApi();
    const user = userEvent.setup();
    renderPage();

    // Defaults to first transaction (plain COP Expense -> no Goal, no FX Rate, no FX Transfer)
    const inspector = await screen.findByTestId("transaction-receipt-inspector");
    expect(within(inspector).getByRole("heading", { name: "Coffee & Pastry" })).toBeInTheDocument();
    expect(within(inspector).queryByText("Goal")).not.toBeInTheDocument();
    expect(within(inspector).queryByText("Locked FX Rate")).not.toBeInTheDocument();
    expect(within(inspector).queryByText("FX Transfer")).not.toBeInTheDocument();

    // Select USD Expense -> shows Locked FX Rate & COP Equivalent
    await user.click(screen.getByTestId("statement-row-3"));
    expect(within(inspector).getByRole("heading", { name: "Cloud Storage" })).toBeInTheDocument();
    expect(within(inspector).getByText("Locked FX Rate")).toBeInTheDocument();
    expect(within(inspector).getByText("4,000.00")).toBeInTheDocument();
    expect(within(inspector).getByText("COP Equivalent")).toBeInTheDocument();

    // Select Transfer with transfer_id -> shows Route and FX Transfer reference
    await user.click(screen.getByTestId("statement-row-4"));
    expect(
      within(inspector).getByRole("heading", { name: "Monthly Vault Move" }),
    ).toBeInTheDocument();
    expect(within(inspector).getByText("Route")).toBeInTheDocument();
    expect(within(inspector).getByText("Nu Main → PiBank")).toBeInTheDocument();
    expect(within(inspector).getByText("FX-009")).toBeInTheDocument();

    // Clicking Delete opens delete confirmation modal with linked-pair option
    await user.click(within(inspector).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Delete Transaction\?/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Delete Linked Pair \(FX-009\)/i })).toBeEnabled();
  });

  it("switches between Statement and Table modes and persists preference in localStorage", async () => {
    mockApi();
    const user = userEvent.setup();
    renderPage();

    await screen.findByTestId("statement-row-1");
    expect(screen.getByRole("button", { name: "Statement" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Table" }));
    await waitFor(() => {
      expect(screen.getByRole("table")).toBeInTheDocument();
    });
    expect(localStorage.getItem("ft:transactionsView")).toBe("table");

    await user.click(screen.getByRole("button", { name: "Statement" }));
    await waitFor(() => {
      expect(screen.getByTestId("statement-row-1")).toBeInTheDocument();
    });
    expect(localStorage.getItem("ft:transactionsView")).toBe("statement");
  });
});
