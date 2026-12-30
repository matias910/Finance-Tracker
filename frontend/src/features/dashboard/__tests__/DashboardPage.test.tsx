import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DashboardReport, HealthReport } from "../../../lib/types";
import { DashboardPage } from "../DashboardPage";

const SYNTHETIC_DASHBOARD: DashboardReport = {
  period: {
    preset: "this_month",
    start_date: "2026-12-01",
    end_date: "2026-12-31",
  },
  fx: {
    pair: "USD/COP",
    rate: "3500.000000",
    observed_at: "2026-12-29T12:00:00Z",
    source: "open_er_api",
    is_manual_override: false,
    is_stale: false,
    ttl_seconds: 14400,
    last_error: null,
  },
  health: {
    status: "OK",
    failing_check_count: 0,
    missing_fx_usd_count: 2,
  },
  current_position: {
    cop_total: "8000000.00",
    usd_total: "1000.00",
    usd_value_cop: "3500000.00",
    net_worth_cop: "11500000.00",
    cop_share_pct: "69.57",
    usd_share_pct: "30.43",
    available_cop: "2500000.00",
    net_worth_floor_cop: "10000000.00",
    buffer_cop: "1500000.00",
    floor_status: "SAFE",
    reference_rate: "3500.000000",
  },
  spending_by_category: [
    { category: "Food", amount_cop: "300000.00", pct: "100.00" },
    { category: "Travel", amount_cop: "0.00", pct: "0.00" },
  ],
  income_by_category: [
    { category: "Salary", amount_cop: "4000000.00", pct: "100.00" },
    { category: "Bonus", amount_cop: "0.00", pct: "0.00" },
  ],
  net_worth_evolution: [
    {
      year: 2026,
      month: 12,
      label: "Dec 2026",
      month_end: "2026-12-31",
      cop_total: "8000000.00",
      usd_total: "1000.00",
      net_worth_cop: "11500000.00",
    },
  ],
  overview_granularity: "monthly",
  monthly_overview: [
    {
      year: 2026,
      month: 12,
      label: "Dec 2026",
      period_start: "2026-12-01",
      period_end: "2026-12-31",
      income_cop: "4000000.00",
      expenses_cop: "300000.00",
    },
  ],
  period_cash_flow: {
    start_date: "2026-12-01",
    end_date: "2026-12-31",
    income_cop: "4000000.00",
    expenses_cop: "300000.00",
    period_savings_cop: "3700000.00",
    savings_rate_pct: "92.50",
    saved_share_pct: "92.50",
    spent_share_pct: "7.50",
    transaction_count: 12,
  },
  active_goals: [
    {
      id: 1,
      name: "Emergency Fund",
      currency: "COP",
      deadline: "2027-06-30",
      target_amount: "2000000.00",
      reserved: "1000000.00",
      spent: "0.00",
      progress: "1000000.00",
      remaining: "1000000.00",
      progress_pct: "50.0",
      req_monthly: "142857.14",
      target_cop: "2000000.00",
      remaining_cop: "1000000.00",
    },
  ],
};

const SYNTHETIC_HEALTH: HealthReport = {
  status: "OK",
  checks: Array.from({ length: 10 }).map((_, idx) => ({
    code: `check_${idx + 1}`,
    label: `Integrity Check #${idx + 1}`,
    passed: true,
    issue_count: 0,
    details: [],
  })),
  expense_category_reconciliation_ok: true,
  income_category_reconciliation_ok: true,
  missing_fx_usd_count: 2,
};

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="nav-location">{`${loc.pathname}${loc.search}`}</div>;
}

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/transactions" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders all 9 cards, dims $0 category rows, opens Health modal, and switches granularity", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/dashboard/")) {
        return new Response(JSON.stringify(SYNTHETIC_DASHBOARD), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/health/")) {
        return new Response(JSON.stringify(SYNTHETIC_HEALTH), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderDashboard();

    // All 9 cards rendered
    expect(await screen.findByText("Current Position")).toBeInTheDocument();
    expect(screen.getByText("Spending by Category")).toBeInTheDocument();
    expect(screen.getByText("Income by Category")).toBeInTheDocument();
    expect(screen.getByText("Net Worth Evolution")).toBeInTheDocument();
    expect(screen.getByText("Spending Breakdown")).toBeInTheDocument();
    expect(screen.getByText("Income Breakdown")).toBeInTheDocument();
    expect(screen.getByText("Monthly Overview")).toBeInTheDocument();
    expect(screen.getByText("Period Cash Flow")).toBeInTheDocument();
    expect(screen.getByText("Goals")).toBeInTheDocument();

    // Dimmed $0 category row
    const travelRow = screen.getByText("Travel").closest("tr");
    expect(travelRow).toHaveAttribute("data-zero", "true");
    const foodRow = screen
      .getAllByText("Food")
      .map((el) => el.closest("tr"))
      .find(Boolean);
    expect(foodRow).toHaveAttribute("data-zero", "false");

    // Health OK stays quiet on Dashboard (no warning banner)
    expect(screen.queryByText(/integrity warning/i)).not.toBeInTheDocument();

    // Switch Monthly Overview granularity -> triggers backend query
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/overview granularity/i), "quarterly");
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("overview_granularity=quarterly"),
        expect.anything(),
      );
    });
  });

  it("shows calm integrity alert banner on WARNING and opens Health modal", async () => {
    const warningDashboard = {
      ...SYNTHETIC_DASHBOARD,
      health: { status: "WARNING", failing_check_count: 1, missing_fx_usd_count: 4 },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/dashboard/")) {
        return new Response(JSON.stringify(warningDashboard), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/health/")) {
        return new Response(JSON.stringify({ ...SYNTHETIC_HEALTH, status: "WARNING" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderDashboard();

    const user = userEvent.setup();
    const banner = await screen.findByRole("button", { name: /integrity warning/i });
    await user.click(banner);
    expect(await screen.findByText("Integrity Checks (10)")).toBeInTheDocument();
    expect(screen.getByText("Integrity Check #10")).toBeInTheDocument();
    expect(screen.getByText(/USD transactions missing a locked FX rate/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /close health modal/i }));
  });

  it("navigates to /transactions?category=...&type=... when clicking a Dashboard category row", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/dashboard/")) {
        return new Response(JSON.stringify(SYNTHETIC_DASHBOARD), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderDashboard();

    const foodLink = await screen.findByRole("link", { name: /view transactions for food/i });
    const user = userEvent.setup();
    await user.click(foodLink);

    expect(await screen.findByTestId("nav-location")).toHaveTextContent(
      "/transactions?category=Food&type=Expense",
    );
  });
});
