import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import { api } from "../../../lib/api";
import type {
  CashReality,
  CategoryBreakdownRow,
  CategoryCap,
  CurrentPosition,
} from "../../../lib/types";
import { CategoryCapsModal } from "../CategoryCapsModal";
import { CategoryTableCard } from "../CategoryTableCard";
import { CurrentPositionCard } from "../CurrentPositionCard";

const BASE_POSITION: CurrentPosition = {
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
};

const POSITIVE_CASH_REALITY: CashReality = {
  available_cop: "2500000.00",
  active_goals_reserved_cop: "300000.00",
  upcoming_scheduled_expenses_cop: "600000.00",
  upcoming_scheduled_count: 3,
  uncommitted_cop: "1600000.00",
  active_goals_monthly_pace_cop: "500000.00",
};

const NEGATIVE_CASH_REALITY: CashReality = {
  available_cop: "200000.00",
  active_goals_reserved_cop: "0.00",
  upcoming_scheduled_expenses_cop: "500000.00",
  upcoming_scheduled_count: 1,
  uncommitted_cop: "-300000.00",
  active_goals_monthly_pace_cop: "0.00",
};

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppSettingsProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </AppSettingsProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("V2 M7.2 Cash Insights & Soft Category Caps", () => {
  it("expands Uncommitted Cash breakdown inside CurrentPositionCard with scheduled link and goal pace", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <CurrentPositionCard
        position={BASE_POSITION}
        cashReality={POSITIVE_CASH_REALITY}
        onUpdateFloor={async () => {}}
        isUpdatingFloor={false}
      />,
    );

    const toggle = screen.getByRole("button", { name: /toggle uncommitted cash breakdown/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    expect(screen.getByText("Available Cash")).toBeInTheDocument();
    expect(screen.getByText(/Reserved for Active Goals/i)).toBeInTheDocument();
    const scheduledLink = screen.getByRole("link", { name: /Upcoming Scheduled \(3\)/i });
    expect(scheduledLink).toHaveAttribute("href", "/transactions?tab=scheduled");
    expect(screen.getByText(/Monthly goal pace/i)).toBeInTheDocument();
  });

  it("styles negative uncommitted cash in terracotta and masks values in Discreet Mode", () => {
    const { container } = renderWithProviders(
      <CurrentPositionCard
        position={BASE_POSITION}
        cashReality={NEGATIVE_CASH_REALITY}
        onUpdateFloor={async () => {}}
        isUpdatingFloor={false}
      />,
    );

    expect(container.querySelector(".text-expense")).toBeTruthy();

    // Verify Discreet Mode masking
    localStorage.setItem("ft:discreet", "true");
    renderWithProviders(
      <CurrentPositionCard
        position={BASE_POSITION}
        cashReality={NEGATIVE_CASH_REALITY}
        onUpdateFloor={async () => {}}
        isUpdatingFloor={false}
      />,
    );
    expect(screen.getAllByText("••••••").length).toBeGreaterThan(0);
  });

  it("renders gracefully when cashReality is absent (stale offline cache)", () => {
    renderWithProviders(
      <CurrentPositionCard
        position={BASE_POSITION}
        onUpdateFloor={async () => {}}
        isUpdatingFloor={false}
      />,
    );
    expect(screen.getByText("Net Worth")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /toggle uncommitted cash breakdown/i }),
    ).not.toBeInTheDocument();
  });

  it("renders hairline cap gauges only on capped rows and clamps overflow bar to 100%", () => {
    const rows: CategoryBreakdownRow[] = [
      {
        category: "Dining",
        amount_cop: "350000.00",
        pct: "50.00",
        cap_limit_cop: "450000.00",
        cap_pct: "77.8",
        cap_remaining_cop: "100000.00",
        cap_status: "ok",
      },
      {
        category: "Entertainment",
        amount_cop: "240000.00",
        pct: "34.29",
        cap_limit_cop: "200000.00",
        cap_pct: "120.0",
        cap_remaining_cop: "-40000.00",
        cap_status: "exceeded",
      },
      {
        category: "Misc",
        amount_cop: "110000.00",
        pct: "15.71",
        cap_limit_cop: null,
        cap_pct: null,
        cap_remaining_cop: null,
        cap_status: null,
      },
    ];

    renderWithProviders(
      <CategoryTableCard title="Spending by Category" rows={rows} transactionType="Expense" />,
    );

    expect(screen.getByTestId("cap-bar-Dining")).toBeInTheDocument();
    const exceededBar = screen.getByTestId("cap-bar-Entertainment");
    expect(exceededBar).toBeInTheDocument();
    expect(exceededBar.firstElementChild).toHaveStyle({ width: "100%" });
    expect(screen.getByText("120.0%")).toBeInTheDocument();

    // Uncapped row must NOT render a cap gauge
    expect(screen.queryByTestId("cap-bar-Misc")).not.toBeInTheDocument();
  });

  it("supports adding, editing, and deleting caps in CategoryCapsModal and disables when offline", async () => {
    const user = userEvent.setup();
    const existingCap: CategoryCap = {
      id: 10,
      category: "Dining",
      monthly_limit_cop: "450000.00",
      created_at: "2026-12-30T10:00:00Z",
      updated_at: "2026-12-30T10:00:00Z",
    };

    vi.spyOn(api, "listCategoryCaps").mockResolvedValue([existingCap]);
    vi.spyOn(api, "transactionCategories").mockResolvedValue({
      expense: ["Dining", "Groceries"],
      income: ["Salary"],
    });
    const upsertSpy = vi.spyOn(api, "upsertCategoryCap").mockResolvedValue({
      id: 11,
      category: "Groceries",
      monthly_limit_cop: "800000.00",
      created_at: "2026-12-30T10:00:00Z",
      updated_at: "2026-12-30T10:00:00Z",
    });
    const updateSpy = vi.spyOn(api, "updateCategoryCap").mockResolvedValue({
      ...existingCap,
      monthly_limit_cop: "500000.00",
    });
    const deleteSpy = vi.spyOn(api, "deleteCategoryCap").mockResolvedValue(undefined);

    const { rerender } = renderWithProviders(
      <CategoryCapsModal open={true} onClose={() => {}} isOffline={false} />,
    );

    await waitFor(() => {
      expect(screen.getByText("Dining")).toBeInTheDocument();
    });

    // Strict <select> dropdown: excludes already-capped "Dining", includes uncapped "Groceries"
    const categorySelect = screen.getByLabelText("Category");
    expect(categorySelect.tagName).toBe("SELECT");
    const optionValues = Array.from(categorySelect.querySelectorAll("option")).map((o) => o.value);
    expect(optionValues).toContain("Groceries");
    expect(optionValues).not.toContain("Dining");
    expect(optionValues).not.toContain("Salary");

    // Add a new cap
    await user.selectOptions(categorySelect, "Groceries");
    await user.type(screen.getByLabelText("Monthly Limit (COP)"), "800000");
    await user.click(screen.getByRole("button", { name: /Add Cap/i }));
    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledWith({
        category: "Groceries",
        monthly_limit_cop: "800000",
      });
    });

    // Edit existing cap
    await user.click(screen.getByRole("button", { name: /Edit cap Dining/i }));
    const editInput = screen.getByLabelText("Edit limit for Dining");
    await user.clear(editInput);
    await user.type(editInput, "500000");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(10, { monthly_limit_cop: "500000" });
    });

    // Delete existing cap
    await user.click(screen.getByRole("button", { name: /Remove cap Dining/i }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(10);
    });

    // Offline disables controls
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <AppSettingsProvider>
          <MemoryRouter>
            <CategoryCapsModal open={true} onClose={() => {}} isOffline={true} />
          </MemoryRouter>
        </AppSettingsProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: /Add Cap/i })).toBeDisabled();
  });

  it("disables the Add Cap form when all defined Expense categories are already capped", async () => {
    vi.spyOn(api, "listCategoryCaps").mockResolvedValue([
      {
        id: 10,
        category: "Dining",
        monthly_limit_cop: "450000.00",
        created_at: "2026-12-30T10:00:00Z",
        updated_at: "2026-12-30T10:00:00Z",
      },
    ]);
    vi.spyOn(api, "transactionCategories").mockResolvedValue({
      expense: ["Dining"],
      income: ["Salary"],
    });

    renderWithProviders(<CategoryCapsModal open={true} onClose={() => {}} isOffline={false} />);

    await waitFor(() => {
      expect(
        screen.getByText("All defined expense categories already have caps."),
      ).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Category")).toBeDisabled();
    expect(screen.getByRole("button", { name: /Add Cap/i })).toBeDisabled();
  });
});
