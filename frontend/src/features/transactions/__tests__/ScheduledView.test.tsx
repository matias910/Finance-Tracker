import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import { TransactionsPage } from "../TransactionsPage";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

const ACCOUNTS_FIXTURE = [
  {
    id: 1,
    name: "Nu Main",
    account_type: "Bank",
    currency: "COP",
    opening_balance: "1000000.00",
    current_balance: "1000000.00",
    is_available: true,
    include_in_net_worth: true,
    is_active: true,
    display_order: 0,
  },
  {
    id: 2,
    name: "Arq USD",
    account_type: "Bank",
    currency: "USD",
    opening_balance: "200.00",
    current_balance: "200.00",
    is_available: false,
    include_in_net_worth: true,
    is_active: true,
    display_order: 1,
  },
];

const SCHEDULED_FIXTURE = {
  rules: [
    {
      id: 10,
      name: "Spotify",
      transaction_type: "Expense",
      from_account: 1,
      from_account_name: "Nu Main",
      to_account: null,
      to_account_name: null,
      category: "Subscriptions",
      goal: null,
      goal_name: null,
      description: "",
      amount: "16900.00",
      currency: "COP",
      fx_rate: null,
      frequency: "monthly",
      day_of_month: 15,
      second_day_of_month: null,
      start_date: "2026-12-15",
      next_run_date: "2027-01-15",
      end_date: null,
      posting_mode: "auto",
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-15T00:00:00Z",
    },
    {
      id: 11,
      name: "Claude Pro",
      transaction_type: "Expense",
      from_account: 2,
      from_account_name: "Arq USD",
      to_account: null,
      to_account_name: null,
      category: "Subscriptions",
      goal: null,
      goal_name: null,
      description: "AI subscription",
      amount: "20.00",
      currency: "USD",
      fx_rate: null,
      frequency: "monthly",
      day_of_month: 30,
      second_day_of_month: null,
      start_date: "2026-12-30",
      next_run_date: "2027-01-30",
      end_date: null,
      posting_mode: "confirm",
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-30T00:00:00Z",
    },
  ],
  pending_occurrences: [
    {
      id: 501,
      rule_id: 11,
      rule_name: "Claude Pro",
      scheduled_date: "2026-12-30",
      status: "pending",
      transaction: null,
      resolved_at: null,
      transaction_type: "Expense",
      from_account: 2,
      from_account_name: "Arq USD",
      to_account: null,
      to_account_name: null,
      category: "Subscriptions",
      goal: null,
      goal_name: null,
      description: "AI subscription",
      amount: "20.00",
      currency: "USD",
      fx_rate: null,
      frequency: "monthly",
    },
  ],
  pending_count: 1,
};

function mockScheduledApis() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();

    if (url.includes("/api/auth/csrf/")) {
      return new Response(JSON.stringify({ detail: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/scheduled/occurrences/501/confirm/") && method === "POST") {
      return new Response(
        JSON.stringify({
          occurrence: { ...SCHEDULED_FIXTURE.pending_occurrences[0], status: "posted" },
          transaction: { id: 999 },
        }),
        { status: 201, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/scheduled/occurrences/501/skip/") && method === "POST") {
      return new Response(
        JSON.stringify({ ...SCHEDULED_FIXTURE.pending_occurrences[0], status: "skipped" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/scheduled/10/") && method === "PATCH") {
      return new Response(JSON.stringify({ ...SCHEDULED_FIXTURE.rules[0], is_active: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/scheduled/") && method === "GET") {
      return new Response(JSON.stringify(SCHEDULED_FIXTURE), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/transactions/categories/")) {
      return new Response(
        JSON.stringify({ expense: ["Subscriptions", "Housing"], income: ["Salary"] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/transactions/")) {
      return new Response(JSON.stringify({ count: 0, next: null, previous: null, results: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/accounts/")) {
      return new Response(JSON.stringify(ACCOUNTS_FIXTURE), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/goals/")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/fx/current/")) {
      return new Response(
        JSON.stringify({
          pair: "USD/COP",
          rate: "4100.000000",
          observed_at: "2026-12-30T00:00:00Z",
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

describe("ScheduledView & Ledger | Scheduled tab switcher (M7.1)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("switches between Ledger and Scheduled tabs and supports ?tab=scheduled deep link", async () => {
    mockScheduledApis();
    renderTransactions("/transactions");

    const scheduledTab = await screen.findByRole("tab", { name: /scheduled/i });
    expect(await within(scheduledTab).findByText("1")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(scheduledTab);

    expect(screen.getByTestId("location-search")).toHaveTextContent("?tab=scheduled");
    expect(await screen.findByText("Due for Confirmation")).toBeInTheDocument();
    expect(screen.getByText("Spotify")).toBeInTheDocument();
  });

  it("confirms a pending USD occurrence with amount and FX override", async () => {
    const fetchSpy = mockScheduledApis();
    renderTransactions("/transactions?tab=scheduled");

    const confirmBtn = await screen.findByRole("button", { name: /^confirm$/i });
    const user = userEvent.setup();
    await user.click(confirmBtn);

    const dialog = await screen.findByRole("dialog", { name: /confirm scheduled transaction/i });
    const amountInput = within(dialog).getByLabelText(/amount \(usd\)/i);
    await user.clear(amountInput);
    await user.type(amountInput, "22.50");

    const fxInput = within(dialog).getByLabelText(/preset fx rate/i);
    await user.type(fxInput, "4150");

    await user.click(within(dialog).getByRole("button", { name: /post transaction/i }));

    await waitFor(() => {
      const confirmCall = fetchSpy.mock.calls.find(
        ([url, init]) =>
          String(url).includes("/api/scheduled/occurrences/501/confirm/") &&
          (init?.method ?? "GET") === "POST",
      );
      expect(confirmCall).toBeDefined();
      const body = JSON.parse(String(confirmCall?.[1]?.body));
      expect(body.amount).toBe("22.50");
      expect(body.fx_rate).toBe("4150");
    });
  });

  it("skips a pending occurrence and pauses an active rule", async () => {
    const fetchSpy = mockScheduledApis();
    renderTransactions("/transactions?tab=scheduled");

    const user = userEvent.setup();
    const skipBtn = await screen.findByRole("button", { name: /^skip$/i });
    await user.click(skipBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/scheduled/occurrences/501/skip/",
        expect.objectContaining({ method: "POST" }),
      );
    });

    const pauseBtn = screen.getByRole("button", { name: /pause spotify/i });
    await user.click(pauseBtn);

    await waitFor(() => {
      const patchCall = fetchSpy.mock.calls.find(
        ([url, init]) => String(url).includes("/api/scheduled/10/") && init?.method === "PATCH",
      );
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({ is_active: false });
    });
  });

  it("masks amounts in Discreet Mode and disables mutations when offline", async () => {
    window.localStorage.setItem("ft:discreet", "true");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    mockScheduledApis();

    renderTransactions("/transactions?tab=scheduled");

    expect(await screen.findByText("Due for Confirmation")).toBeInTheDocument();
    // Discreet mode renders masked amounts
    expect(screen.getAllByText(/••••/).length).toBeGreaterThan(0);

    // Mutations disabled offline
    expect(screen.getByRole("button", { name: /new scheduled/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^confirm$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^skip$/i })).toBeDisabled();
  });
});
