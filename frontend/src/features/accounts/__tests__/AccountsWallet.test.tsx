import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import type { Account } from "../../../lib/types";
import { AccountsPage } from "../AccountsPage";

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 1,
    name: "Nu Main",
    account_type: "Bank",
    currency: "COP",
    opening_balance: "1000000.00",
    current_balance: "2450000.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 1,
  },
  {
    id: 2,
    name: "PiBank",
    account_type: "Savings",
    currency: "COP",
    opening_balance: "500000.00",
    current_balance: "3200000.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 2,
  },
  {
    id: 3,
    name: "USD cash",
    account_type: "Savings",
    currency: "USD",
    opening_balance: "100.00",
    current_balance: "250.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 3,
  },
  {
    id: 4,
    name: "Credit Card",
    account_type: "Credit Card",
    currency: "COP",
    opening_balance: "0.00",
    current_balance: "-310000.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 4,
  },
  {
    id: 5,
    name: "Money Lent",
    account_type: "Receivable",
    currency: "COP",
    opening_balance: "0.00",
    current_balance: "400000.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 5,
  },
  {
    id: 6,
    name: "Money Borrowed",
    account_type: "Liability",
    currency: "COP",
    opening_balance: "0.00",
    current_balance: "-150000.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 6,
  },
];

function mockMatchMedia(compactWallet: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 1023px)" ? compactWallet : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function renderAccounts(options?: { discreet?: boolean }) {
  if (options?.discreet) {
    window.localStorage.setItem("ft:discreet", "true");
  }
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppSettingsProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AccountsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </AppSettingsProvider>,
  );
}

describe("AccountsPage — Tactile Wallet Experience (M6.7)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia(false);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_ACCOUNTS), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders Wallet gallery by default, separates IOUs & Obligations, and classifies USD cash as banknote", async () => {
    renderAccounts();

    const walletRegion = await screen.findByRole("region", { name: /^wallet$/i });
    expect(within(walletRegion).getByText("Nu Main")).toBeInTheDocument();
    expect(within(walletRegion).getByText("PiBank")).toBeInTheDocument();
    expect(within(walletRegion).getByText("USD cash")).toBeInTheDocument();
    expect(within(walletRegion).getByRole("heading", { name: "Credit Card" })).toBeInTheDocument();

    // USD cash stored as Savings must render with cash banknote archetype
    const usdCashCard = within(walletRegion).getByText("USD cash").closest("article");
    expect(usdCashCard).toHaveAttribute("data-archetype", "cash");

    // Receivables & Liabilities live in the dedicated IOUs & Obligations section
    expect(within(walletRegion).queryByText("Money Lent")).not.toBeInTheDocument();
    const obligationsSection = screen.getByRole("region", { name: /ious & obligations/i });
    expect(within(obligationsSection).getByText("Money Lent")).toBeInTheDocument();
    expect(within(obligationsSection).getByText("Owed to you")).toBeInTheDocument();
    expect(within(obligationsSection).getByText("Money Borrowed")).toBeInTheDocument();
    expect(within(obligationsSection).getByText("You owe")).toBeInTheDocument();
  });

  it("persists Wallet | List view toggle in localStorage under ft:accountsView", async () => {
    const user = userEvent.setup();
    renderAccounts();

    expect(await screen.findByText("Nu Main")).toBeInTheDocument();
    const listBtn = screen.getByRole("button", { name: /^list$/i });
    const walletBtn = screen.getByRole("button", { name: /^wallet$/i });

    expect(walletBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(listBtn);

    expect(listBtn).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("ft:accountsView")).toBe("list");
    expect(screen.getByRole("table")).toBeInTheDocument();

    await user.click(walletBtn);
    expect(window.localStorage.getItem("ft:accountsView")).toBe("wallet");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("filters accounts using count-only filter pills (All, Liquid, USD, Vaults)", async () => {
    const user = userEvent.setup();
    renderAccounts();

    expect(await screen.findByText("Nu Main")).toBeInTheDocument();

    // Vaults should include PiBank only (excluding USD cash)
    await user.click(screen.getByRole("button", { name: /vaults/i }));
    expect(screen.getByText("PiBank")).toBeInTheDocument();
    expect(screen.queryByText("USD cash")).not.toBeInTheDocument();
    expect(screen.queryByText("Nu Main")).not.toBeInTheDocument();
    expect(screen.queryByText("Money Lent")).not.toBeInTheDocument();

    // USD filter should show USD cash
    await user.click(screen.getByRole("button", { name: /usd/i }));
    expect(screen.getByText("USD cash")).toBeInTheDocument();
    expect(screen.queryByText("PiBank")).not.toBeInTheDocument();

    // Liquid filter should show Nu Main and Credit Card
    await user.click(screen.getByRole("button", { name: /liquid/i }));
    expect(screen.getByText("Nu Main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Credit Card" })).toBeInTheDocument();
    expect(screen.queryByText("PiBank")).not.toBeInTheDocument();
  });

  it("expands and collapses stacked wallet cards on <lg viewports to reveal Edit/Delete", async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();
    renderAccounts();

    const nuTrigger = await screen.findByRole("button", { name: /nu main/i });
    expect(nuTrigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /edit account nu main/i })).not.toBeInTheDocument();

    // Tap to expand -> reveals Opening Balance & Edit/Delete
    await user.click(nuTrigger);
    expect(nuTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /edit account nu main/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete account nu main/i })).toBeInTheDocument();

    // M7.5a GPU guardrails: compositor-only transition, cascade-safe elevation, no shadow-2xl or backdrop-blur
    const nuCard = nuTrigger.closest("article");
    expect(nuCard?.className).toContain("wallet-stack-card");
    expect(nuCard?.className).toContain("wallet-card-elevation");
    expect(nuCard?.className).toContain("transition-transform");
    expect(nuCard?.className).not.toContain("transition-all");
    expect(nuCard?.className).not.toContain("shadow-2xl");
    expect(nuCard?.className).not.toContain("backdrop-blur");

    // Next card receives positive top margin clearance instead of negative overlap
    const piCard = screen.getByRole("button", { name: /pibank/i }).closest("article");
    expect(piCard?.className).toContain("mt-3.5");
    expect(piCard?.className).not.toContain("-mt-5");
    expect(piCard?.className).not.toContain("transition-all");

    // Tap again to collapse
    await user.click(nuTrigger);
    expect(nuTrigger).toHaveAttribute("aria-expanded", "false");
  });

  it("masks all balances when Discreet Mode is enabled", async () => {
    renderAccounts({ discreet: true });

    expect(await screen.findByText("Nu Main")).toBeInTheDocument();
    expect(screen.queryByText("$2,450,000")).not.toBeInTheDocument();
    expect(screen.queryByText("US$250.00")).not.toBeInTheDocument();
    expect(screen.getAllByText("••••••").length).toBeGreaterThanOrEqual(4);
  });
});
