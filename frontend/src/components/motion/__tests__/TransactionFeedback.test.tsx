import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import type { GoalMetrics, Transaction } from "../../../lib/types";
import { TransactionFeedbackProvider } from "../TransactionFeedback";
import {
  resolveExpenseAnimationFamily,
  useTransactionFeedback,
} from "../transactionFeedbackContext";

const BASE_TXN: Transaction = {
  id: 42,
  date: "2026-12-30",
  transaction_type: "Expense",
  from_account: 1,
  from_account_name: "Nu Main",
  to_account: null,
  to_account_name: null,
  category: "Transport",
  description: "Uber to airport",
  amount: "45000.00",
  currency: "COP",
  goal: null,
  goal_name: null,
  fx_rate: null,
  fx_rate_is_locked: false,
  cop_equivalent: "45000.00",
  transfer_id: "",
  created_at: "2026-12-30T10:00:00Z",
  updated_at: "2026-12-30T10:00:00Z",
};

const SAMPLE_GOAL: GoalMetrics = {
  id: 7,
  name: "Emergency Fund",
  target_amount: "10000000.00",
  currency: "COP",
  deadline: "2027-12-31",
  icon: "",
  color: "",
  reserved: "5000000.00",
  spent: "0.00",
  progress: "5000000.00",
  remaining: "5000000.00",
  progress_pct: "50.00",
  req_monthly: "416666.67",
  target_cop: "10000000.00",
  remaining_cop: "5000000.00",
};

function Harness() {
  const { emitTransaction, emitFxTransfer, recentTransactionId } = useTransactionFeedback();
  return (
    <div>
      <span data-testid="recent-id">{recentTransactionId ?? "none"}</span>
      <button
        type="button"
        onClick={() =>
          emitTransaction({
            ...BASE_TXN,
            id: 101,
            transaction_type: "Income",
            category: "Salary",
            description: "Monthly payroll",
            amount: "5000000.00",
          })
        }
      >
        Emit Income
      </button>
      <button type="button" onClick={() => emitTransaction(BASE_TXN)}>
        Emit Transport Expense
      </button>
      <button
        type="button"
        onClick={() =>
          emitTransaction(
            {
              ...BASE_TXN,
              id: 103,
              transaction_type: "Transfer",
              category: "",
              description: "Save for fund",
              from_account_name: "Nu Main",
              to_account_name: "PiBank",
              goal: 7,
              goal_name: "Emergency Fund",
              amount: "500000.00",
            },
            [SAMPLE_GOAL],
          )
        }
      >
        Emit Goal Transfer
      </button>
      <button
        type="button"
        onClick={() =>
          emitFxTransfer({
            transfer_id: "FX-100",
            outgoing: {
              ...BASE_TXN,
              id: 201,
              transaction_type: "Transfer",
              from_account_name: "Nu Main",
              to_account_name: null,
              currency: "COP",
              amount: "400000.00",
            },
            incoming: {
              ...BASE_TXN,
              id: 202,
              transaction_type: "Transfer",
              from_account_name: null,
              to_account_name: "Arq USD",
              currency: "USD",
              amount: "100.00",
            },
          })
        }
      >
        Emit FX
      </button>
    </div>
  );
}

function renderHarness() {
  return render(
    <AppSettingsProvider>
      <TransactionFeedbackProvider>
        <Harness />
      </TransactionFeedbackProvider>
    </AppSettingsProvider>,
  );
}

describe("TransactionFeedback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("maps expense categories to their signature animation families", () => {
    expect(resolveExpenseAnimationFamily("Transport")).toBe("transport");
    expect(resolveExpenseAnimationFamily("Food & Dining")).toBe("food");
    expect(resolveExpenseAnimationFamily("Subscriptions")).toBe("subscriptions");
    expect(resolveExpenseAnimationFamily("Health")).toBe("health");
    expect(resolveExpenseAnimationFamily("Personal Care")).toBe("personal");
    expect(resolveExpenseAnimationFamily("Miscellaneous")).toBe("default");
  });

  it("renders Income sweep, Expense category class, Goal Transfer route + bar, FX flip badge, and dismisses cleanly", async () => {
    const user = userEvent.setup();
    renderHarness();

    // 1. Income
    await user.click(screen.getByRole("button", { name: "Emit Income" }));
    const incomePill = screen.getByTestId("transaction-feedback-pill");
    expect(incomePill).toHaveAttribute("data-feedback-kind", "income");
    expect(incomePill).toHaveTextContent("+$5,000,000");
    expect(screen.getByTestId("recent-id")).toHaveTextContent("101");

    // 2. Expense (Transport category-aware icon class)
    await user.click(screen.getByRole("button", { name: "Emit Transport Expense" }));
    const expPill = screen.getByTestId("transaction-feedback-pill");
    expect(expPill).toHaveAttribute("data-feedback-kind", "expense");
    expect(expPill).toHaveAttribute("data-expense-family", "transport");
    expect(screen.getByTestId("feedback-icon-badge").className).toContain(
      "feedback-icon-transport",
    );

    // 3. Goal-linked Transfer -> route strip + goal progress strip
    await user.click(screen.getByRole("button", { name: "Emit Goal Transfer" }));
    expect(screen.getByTestId("feedback-route-strip")).toHaveTextContent("Nu Main");
    expect(screen.getByTestId("feedback-route-strip")).toHaveTextContent("PiBank");
    expect(screen.getByTestId("feedback-goal-strip")).toHaveTextContent("Emergency Fund");
    expect(screen.getByTestId("feedback-goal-strip")).toHaveTextContent("50%");

    // 4. FX Transfer -> currency flip badge
    await user.click(screen.getByRole("button", { name: "Emit FX" }));
    expect(screen.getByTestId("feedback-fx-badge")).toHaveTextContent("COP ⇄ USD");

    // 5. Dismiss button closes pill cleanly
    await user.click(screen.getByRole("button", { name: /dismiss notification/i }));
    expect(screen.queryByTestId("transaction-feedback-pill")).not.toBeInTheDocument();
  });

  it("omits icon animation classes when prefers-reduced-motion: reduce is active", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Emit Transport Expense" }));
    expect(screen.getByTestId("feedback-icon-badge").className).not.toContain(
      "feedback-icon-transport",
    );
  });
});
