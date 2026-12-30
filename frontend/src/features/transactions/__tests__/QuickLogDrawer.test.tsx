import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLastFromAccountId, setLastToAccountId } from "../../../lib/preferences";
import type { Account, GoalMetrics } from "../../../lib/types";
import { QuickLogDrawer } from "../QuickLogDrawer";

const ACCOUNTS: Account[] = [
  {
    id: 1,
    name: "Nu Main",
    account_type: "Bank",
    currency: "COP",
    opening_balance: "1000000.00",
    current_balance: "1200000.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 1,
  },
  {
    id: 2,
    name: "Arq USD",
    account_type: "Bank",
    currency: "USD",
    opening_balance: "500.00",
    current_balance: "750.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 2,
  },
  {
    id: 3,
    name: "PiBank",
    account_type: "Savings",
    currency: "COP",
    opening_balance: "2000000.00",
    current_balance: "2500000.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 3,
  },
];

const GOALS: GoalMetrics[] = [
  {
    id: 10,
    name: "Emergency Fund",
    currency: "COP",
    deadline: "2027-06-30",
    target_amount: "5000000.00",
    reserved: "2000000.00",
    spent: "0.00",
    progress: "2000000.00",
    remaining: "3000000.00",
    progress_pct: "40.0",
    req_monthly: "428571.43",
    target_cop: "5000000.00",
    remaining_cop: "3000000.00",
  },
];

const CATEGORIES = {
  expense: ["Food", "Transport", "Utilities"],
  income: ["Salary", "Freelance"],
};

describe("QuickLogDrawer", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("pre-fills smart defaults, auto-fills locked FX for USD, and submits via quick category chip", async () => {
    const onCreateTransaction = vi.fn().mockResolvedValue(undefined);
    const onCreateFxTransfer = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <QuickLogDrawer
        open
        onClose={onClose}
        accounts={ACCOUNTS}
        goals={GOALS}
        categories={CATEGORIES}
        liveFxRate="3650.250000"
        onCreateTransaction={onCreateTransaction}
        onCreateFxTransfer={onCreateFxTransfer}
        isSubmitting={false}
      />,
    );

    // Defaults: Expense mode, Nu Main (first available COP account) selected
    const fromSelect = screen.getByLabelText(/from account/i) as HTMLSelectElement;
    expect(fromSelect.value).toBe("1");

    const user = userEvent.setup();

    // Switching to USD account auto-switches currency to USD and pre-fills live FX rate
    await user.selectOptions(fromSelect, "2");
    const fxInput = screen.getByLabelText(/locked fx rate/i) as HTMLInputElement;
    expect(fxInput.value).toBe("3650.250000");

    // Tap quick category chip "Food"
    await user.click(screen.getByRole("button", { name: "Food" }));

    // Enter amount and goal
    await user.type(screen.getByLabelText(/^amount$/i), "25.50");
    await user.selectOptions(screen.getByLabelText(/goal/i), "10");

    await user.click(screen.getByRole("button", { name: /save expense/i }));

    expect(onCreateTransaction).toHaveBeenCalledTimes(1);
    expect(onCreateTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        transaction_type: "Expense",
        from_account: 2,
        to_account: null,
        currency: "USD",
        amount: "25.50",
        fx_rate: "3650.250000",
        category: "Food",
        goal: 10,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("never pre-fills identical From and To accounts on Transfer/Lend/Return when remembered IDs match", async () => {
    setLastFromAccountId(1);
    setLastToAccountId(1);

    render(
      <QuickLogDrawer
        open
        onClose={vi.fn()}
        accounts={ACCOUNTS}
        goals={GOALS}
        categories={CATEGORIES}
        liveFxRate="3650.00"
        onCreateTransaction={vi.fn().mockResolvedValue(undefined)}
        onCreateFxTransfer={vi.fn().mockResolvedValue(undefined)}
        isSubmitting={false}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Transfer" }));

    const fromSelect = screen.getByLabelText(/from account/i) as HTMLSelectElement;
    const toSelect = screen.getByLabelText(/to account/i) as HTMLSelectElement;
    expect(fromSelect.value).toBe("1");
    expect(toSelect.value).toBe("");
  });

  it("supports atomic 2-leg FX Transfer mode with opposite-currency defaults", async () => {
    const onCreateFxTransfer = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <QuickLogDrawer
        open
        onClose={onClose}
        accounts={ACCOUNTS}
        goals={GOALS}
        categories={CATEGORIES}
        liveFxRate="3600.00"
        onCreateTransaction={vi.fn().mockResolvedValue(undefined)}
        onCreateFxTransfer={onCreateFxTransfer}
        isSubmitting={false}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "FX Transfer" }));

    const fromSelect = screen.getByLabelText(/from account/i) as HTMLSelectElement;
    const toSelect = screen.getByLabelText(/to account/i) as HTMLSelectElement;
    expect(fromSelect.value).toBe("1"); // Nu Main (COP)
    expect(toSelect.value).toBe("2"); // Arq USD (USD)

    const fxInput = screen.getByLabelText(/locked fx rate/i) as HTMLInputElement;
    expect(fxInput.value).toBe("3600.00");

    await user.type(screen.getByLabelText(/outgoing/i), "360000.00");
    await user.type(screen.getByLabelText(/incoming/i), "100.00");
    await user.click(screen.getByRole("button", { name: /save linked fx transfer/i }));

    expect(onCreateFxTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        from_account: 1,
        to_account: 2,
        from_amount: "360000.00",
        to_amount: "100.00",
        fx_rate: "3600.00",
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
