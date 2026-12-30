import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountsPage } from "../accounts/AccountsPage";
import { GoalsPage } from "../goals/GoalsPage";
import { TransactionsPage } from "../transactions/TransactionsPage";

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Core Management Views", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("GoalsPage renders native currencies (COP & USD) and Req. Monthly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            id: 1,
            name: "Laptop",
            currency: "USD",
            deadline: "2027-06-30",
            target_amount: "1000.00",
            reserved: "400.00",
            spent: "0.00",
            progress: "400.00",
            remaining: "600.00",
            progress_pct: "40.0",
            req_monthly: "85.71",
            target_cop: "3500000.00",
            remaining_cop: "2100000.00",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    wrap(<GoalsPage />);
    expect(await screen.findByRole("heading", { name: "Laptop" })).toBeInTheDocument();
    expect(screen.getByText("US$1,000.00")).toBeInTheDocument();
    expect(screen.getByText("US$85.71")).toBeInTheDocument();
  });

  it("AccountsPage displays 409 conflict message when deleting referenced account", async () => {
    document.cookie = "csrftoken=test-token";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/accounts/") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              name: "Main Checking",
              account_type: "Bank",
              currency: "COP",
              opening_balance: "1000000.00",
              current_balance: "1250000.00",
              is_available: true,
              include_in_net_worth: true,
              is_active: true,
              display_order: 1,
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/api/accounts/1/") && init?.method === "DELETE") {
        return new Response(
          JSON.stringify({
            detail: "Cannot delete an account referenced by existing transactions.",
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 404 });
    });

    wrap(<AccountsPage />);
    expect(await screen.findByText("Main Checking")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /delete account main checking/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot delete an account/i);
  });

  it("TransactionsPage renders floating FX badge for blank-FX USD rows", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/transactions/categories/")) {
        return new Response(JSON.stringify({ expense: ["Food"], income: ["Salary"] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/transactions/")) {
        return new Response(
          JSON.stringify({
            count: 1,
            next: null,
            previous: null,
            results: [
              {
                id: 10,
                date: "2026-11-15",
                transaction_type: "Income",
                from_account: null,
                from_account_name: null,
                to_account: 2,
                to_account_name: "USD Savings",
                category: "Freelance",
                description: "Sample client invoice",
                amount: "100.00",
                currency: "USD",
                goal: null,
                goal_name: null,
                fx_rate: null,
                fx_rate_is_locked: false,
                cop_equivalent: "350000.00",
                transfer_id: "",
                created_at: "2026-11-15T00:00:00Z",
                updated_at: "2026-11-15T00:00:00Z",
              },
            ],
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

    wrap(<TransactionsPage />);
    expect(await screen.findByText("Floating")).toBeInTheDocument();
    const statementRow = screen.getByTestId("statement-row-10");
    expect(statementRow).toHaveTextContent("+US$100.00");
  });
});
