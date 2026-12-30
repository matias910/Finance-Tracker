import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import type { Account, GoalMetrics } from "../../../lib/types";
import { QuickLogContext, type QuickLogOpenOptions } from "../../transactions/quickLogContext";
import { QuickLogDrawer } from "../../transactions/QuickLogDrawer";
import { GoalsPage } from "../GoalsPage";

const SAMPLE_GOALS: GoalMetrics[] = [
  {
    id: 1,
    name: "Europe Trip",
    currency: "USD",
    deadline: "2027-08-01",
    target_amount: "3000.00",
    reserved: "600.00",
    spent: "0.00",
    progress: "600.00",
    remaining: "2400.00",
    progress_pct: "20.0",
    req_monthly: "200.00",
    target_cop: "10800000.00",
    remaining_cop: "8640000.00",
    icon: "plane",
    color: "slate",
  },
  {
    id: 2,
    name: "New Laptop",
    currency: "USD",
    deadline: "2027-05-01",
    target_amount: "1000.00",
    reserved: "750.00",
    spent: "0.00",
    progress: "750.00",
    remaining: "250.00",
    progress_pct: "75.0",
    req_monthly: "50.00",
    target_cop: "3600000.00",
    remaining_cop: "900000.00",
    icon: "",
    color: "",
  },
  {
    id: 3,
    name: "Galaxy Buds",
    currency: "COP",
    deadline: "2026-10-01",
    target_amount: "500000.00",
    reserved: "0.00",
    spent: "500000.00",
    progress: "500000.00",
    remaining: "0.00",
    progress_pct: "100.0",
    req_monthly: "0.00",
    target_cop: "500000.00",
    remaining_cop: "0.00",
    icon: "",
    color: "",
  },
];

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 10,
    name: "Nu Main",
    account_type: "Bank",
    currency: "COP",
    opening_balance: "1000000.00",
    current_balance: "1000000.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 1,
  },
  {
    id: 11,
    name: "Arq USD",
    account_type: "Bank",
    currency: "USD",
    opening_balance: "500.00",
    current_balance: "500.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 2,
  },
  {
    id: 12,
    name: "USD Savings",
    account_type: "Savings",
    currency: "USD",
    opening_balance: "200.00",
    current_balance: "200.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 3,
  },
];

function renderGoals(options?: { onOpenQuickLog?: (opts?: QuickLogOpenOptions) => void }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const openQuickLog = options?.onOpenQuickLog ?? vi.fn();
  return {
    openQuickLog,
    ...render(
      <AppSettingsProvider>
        <QueryClientProvider client={qc}>
          <QuickLogContext.Provider value={{ openQuickLog }}>
            <MemoryRouter>
              <GoalsPage />
            </MemoryRouter>
          </QuickLogContext.Provider>
        </QueryClientProvider>
      </AppSettingsProvider>,
    ),
  };
}

describe("GoalsPage Spotlight & Customization", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults Spotlight to highest-progress active goal, switches selection, and toggles List view", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_GOALS), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    renderGoals();

    // Subtitle shows total · active · achieved
    expect(await screen.findByText(/3 goals · 2 active · 1 achieved/i)).toBeInTheDocument();

    // Highest-progress active goal (New Laptop @ 75%) is selected by default
    const stage = screen.getByRole("region", { name: /goal spotlight/i });
    expect(within(stage).getByRole("heading", { name: "New Laptop" })).toBeInTheDocument();
    expect(within(stage).getByTestId("spotlight-dial-progress")).toHaveTextContent("US$750.00");

    // Click Achieved goal (Galaxy Buds) in selector rail -> shows Target / Spent / Target Date
    const user = userEvent.setup();
    const rail = screen.getByRole("complementary", { name: /goals selector/i });
    await user.click(within(rail).getByRole("button", { name: /galaxy buds/i }));

    expect(within(stage).getByRole("heading", { name: "Galaxy Buds" })).toBeInTheDocument();
    expect(within(stage).getByText(/achieved goal/i)).toBeInTheDocument();
    expect(within(stage).getByText(/target date/i)).toBeInTheDocument();
    expect(within(stage).queryByRole("button", { name: /add funds/i })).not.toBeInTheDocument();

    // Toggle to List view and verify localStorage persistence
    await user.click(screen.getByRole("tab", { name: /list/i }));
    expect(window.localStorage.getItem("ft:goalsView")).toBe("list");
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("masks all Spotlight figures when Discreet Mode is active", async () => {
    window.localStorage.setItem("ft:discreet", "true");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_GOALS), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    renderGoals();

    const dialProgress = await screen.findByTestId("spotlight-dial-progress");
    expect(dialProgress).toHaveTextContent("••••••");
    expect(screen.queryByText("US$750.00")).not.toBeInTheDocument();
  });

  it("auto-suggests icon & color while typing in modal, supports manual override + reset, and submits cleanly", async () => {
    document.cookie = "csrftoken=test-token";
    let postedBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/goals/") && init?.method === "POST") {
        postedBody = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            ...SAMPLE_GOALS[0],
            id: 99,
            name: String(postedBody?.name ?? ""),
            icon: String(postedBody?.icon ?? ""),
            color: String(postedBody?.color ?? ""),
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(SAMPLE_GOALS), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    renderGoals();
    await screen.findByText(/3 goals/i);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /new goal/i }));

    const preview = screen.getByTestId("goal-modal-preview");
    expect(preview).toHaveAttribute("data-icon", "target");
    expect(preview).toHaveAttribute("data-color", "emerald");

    // Typing "Viaje a Europa" updates preview dynamically in Auto mode
    fireEvent.change(screen.getByLabelText(/goal name/i), { target: { value: "Viaje a Europa" } });
    expect(preview).toHaveAttribute("data-icon", "plane");
    expect(preview).toHaveAttribute("data-color", "slate");
    expect(screen.getByText(/^Auto$/)).toBeInTheDocument();

    // Manually pick Camera icon & Plum color -> shows Reset to auto
    await user.click(screen.getByRole("button", { name: "Icon Camera" }));
    await user.click(screen.getByRole("button", { name: "Color Plum" }));
    expect(preview).toHaveAttribute("data-icon", "camera");
    expect(preview).toHaveAttribute("data-color", "plum");
    expect(screen.getByRole("button", { name: /reset to auto/i })).toBeInTheDocument();

    // Reset to auto restores plane + slate and submits empty strings ("")
    await user.click(screen.getByRole("button", { name: /reset to auto/i }));
    expect(preview).toHaveAttribute("data-icon", "plane");
    expect(preview).toHaveAttribute("data-color", "slate");

    fireEvent.change(screen.getByLabelText(/target amount/i), { target: { value: "2500" } });
    fireEvent.change(screen.getByLabelText(/deadline/i), { target: { value: "2028-01-01" } });
    await user.click(screen.getByRole("button", { name: /create goal/i }));

    expect(postedBody).toEqual({
      name: "Viaje a Europa",
      target_amount: "2500",
      currency: "COP",
      deadline: "2028-01-01",
      icon: "",
      color: "",
    });
  });

  it("wires + Add Funds to QuickLogDrawer with Transfer mode, goal pre-selected, and matching-currency accounts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_GOALS), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const openSpy = vi.fn();
    renderGoals({ onOpenQuickLog: openSpy });

    const stage = await screen.findByRole("region", { name: /goal spotlight/i });
    const user = userEvent.setup();
    await user.click(within(stage).getByRole("button", { name: /add funds/i }));

    expect(openSpy).toHaveBeenCalledWith({
      initialGoalId: 2,
      initialType: "Transfer",
    });

    // Verify QuickLogDrawer honors initialGoalId, initialType, and matching USD accounts
    render(
      <QuickLogDrawer
        open={true}
        onClose={vi.fn()}
        accounts={SAMPLE_ACCOUNTS}
        goals={SAMPLE_GOALS}
        categories={{ expense: [], income: [] }}
        liveFxRate="3600.00"
        onCreateTransaction={vi.fn()}
        onCreateFxTransfer={vi.fn()}
        isSubmitting={false}
        initialGoalId={2}
        initialType="Transfer"
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("tab", { name: "Transfer" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect((within(dialog).getByLabelText(/goal \(optional\)/i) as HTMLSelectElement).value).toBe(
      "2",
    );
    expect((within(dialog).getByLabelText(/from account/i) as HTMLSelectElement).value).toBe("11");
    expect((within(dialog).getByLabelText(/to account/i) as HTMLSelectElement).value).toBe("12");
  });
});
