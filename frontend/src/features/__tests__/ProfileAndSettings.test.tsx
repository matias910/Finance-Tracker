import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/layout/AppShell";
import { AppSettingsProvider } from "../../lib/appSettings";
import { AccountsPage } from "../accounts/AccountsPage";
import { ProfilePage } from "../profile/ProfilePage";
import { SettingsPage } from "../settings/SettingsPage";

function renderApp(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppSettingsProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/accounts" element={<AccountsPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </AppSettingsProvider>,
  );
}

function mockStandardApis(extraHandler?: (url: string, init?: RequestInit) => Response | null) {
  document.cookie = "csrftoken=test-csrf-token";
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (extraHandler) {
      const custom = extraHandler(url, init);
      if (custom) return custom;
    }
    if (url.includes("/api/auth/me/")) {
      return new Response(
        JSON.stringify({ authenticated: true, username: "matias", email: "m@example.com" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/accounts/")) {
      return new Response(
        JSON.stringify([
          {
            id: 1,
            name: "Nu Main",
            account_type: "Bank",
            currency: "COP",
            opening_balance: "1000000.00",
            current_balance: "2500000.00",
            is_available: true,
            include_in_net_worth: true,
            is_active: true,
            display_order: 1,
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/goals/")) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/transactions/categories/")) {
      return new Response(JSON.stringify({ expense: [], income: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/settings/")) {
      return new Response(
        JSON.stringify({
          net_worth_floor_cop: "10000000.00",
          updated_at: "2026-12-30T00:00:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/fx/current/")) {
      return new Response(
        JSON.stringify({
          pair: "USD/COP",
          rate: "3500.000000",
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
    if (url.includes("/api/health/")) {
      return new Response(
        JSON.stringify({
          status: "OK",
          checks: [{ code: "c1", label: "Check 1", passed: true, issue_count: 0, details: [] }],
          expense_category_reconciliation_ok: true,
          income_category_reconciliation_ok: true,
          missing_fx_usd_count: 0,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/api/integrations/sheets-status/")) {
      return new Response(JSON.stringify({ configured: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(null, { status: 404 });
  });
}

describe("Milestone 6 — Navigation, Settings & Profile", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.add("dark");
    document.documentElement.dataset.accent = "emerald";
    document.documentElement.dataset.atmosphere = "midnight";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists theme, language (EN/ES), number/date format, and discreet mode in localStorage", async () => {
    mockStandardApis((url, init) => {
      if (url.includes("/api/integrations/sheets-test/") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            configured: true,
            ok: true,
            status_code: 200,
            detail: "Google Sheets webhook responded OK.",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return null;
    });

    renderApp("/settings");
    const user = userEvent.setup();

    // Switch theme to Light -> removes .dark class & persists
    await user.click(await screen.findByRole("button", { name: "Light" }));
    expect(window.localStorage.getItem("ft:theme")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    // Switch number & date format -> updates preview & persists
    await user.click(screen.getByRole("button", { name: "1.000.000" }));
    await user.click(screen.getByRole("button", { name: "DD/MM/YYYY" }));
    expect(window.localStorage.getItem("ft:number_format")).toBe("dot");
    expect(window.localStorage.getItem("ft:date_format")).toBe("DD/MM/YYYY");
    expect(screen.getByText(/\$12\.500\.000 · \$1\.234,50 · 30\/12\/2026/)).toBeInTheDocument();

    // Test Google Sheets ping
    await user.click(screen.getByRole("button", { name: /send test ping/i }));
    expect(await screen.findByText(/webhook responded ok/i)).toBeInTheDocument();

    // Switch language to Español -> updates page heading & nav labels
    await user.click(screen.getByRole("button", { name: "Español" }));
    expect(window.localStorage.getItem("ft:language")).toBe("es");
    expect(screen.getByRole("heading", { name: "Ajustes" })).toBeInTheDocument();
  });

  it("toggles Discreet Mode from top bar and masks monetary amounts on Accounts", async () => {
    mockStandardApis();
    renderApp("/accounts");
    const user = userEvent.setup();

    const nuCard = (await screen.findByText("Nu Main")).closest("article");
    expect(nuCard).toHaveTextContent("$2,500,000");

    await user.click(screen.getByRole("button", { name: /hide monetary amounts/i }));
    expect(window.localStorage.getItem("ft:discreet")).toBe("true");
    expect(nuCard).not.toHaveTextContent("$2,500,000");
    expect(screen.getAllByText("••••••").length).toBeGreaterThan(0);
  });

  it("handles Change Password and 2-step Import (Preview -> Confirm) on Profile", async () => {
    const fetchSpy = mockStandardApis((url, init) => {
      if (url.includes("/api/auth/change-password/") && init?.method === "POST") {
        return new Response(JSON.stringify({ detail: "Password updated successfully." }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/import/?dry_run=true") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            dry_run: true,
            detected_format: "finance_tracker_json",
            batch_id: null,
            rows_read: 5,
            rows_accepted: 5,
            rows_rejected: 0,
            rows_skipped: 0,
            warning_count: 0,
            truncated_logs: false,
            issues: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/import/?dry_run=false") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            dry_run: false,
            detected_format: "finance_tracker_json",
            batch_id: 42,
            rows_read: 5,
            rows_accepted: 5,
            rows_rejected: 0,
            rows_skipped: 0,
            warning_count: 0,
            truncated_logs: false,
            issues: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return null;
    });

    renderApp("/profile");
    const user = userEvent.setup();

    // 1. Change password
    await user.type(await screen.findByLabelText("Current Password"), "OldStrongPass!1");
    await user.type(screen.getByLabelText("New Password"), "NewStrongPass!2");
    await user.type(screen.getByLabelText("Confirm New Password"), "NewStrongPass!2");
    await user.click(screen.getByRole("button", { name: /update password/i }));
    expect(await screen.findByText(/password updated successfully/i)).toBeInTheDocument();

    // 2. 2-step Import: select file -> Preview (dry_run=true) -> Confirm Import (dry_run=false)
    const fileInput = screen.getByLabelText(/choose \.zip or \.json file/i);
    const file = new File([JSON.stringify({ accounts: [] })], "backup.json", {
      type: "application/json",
    });
    await user.upload(fileInput, file);

    await user.click(screen.getByRole("button", { name: /preview \(dry-run\)/i }));
    expect(await screen.findByText(/dry-run preview complete/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /confirm import/i }));
    expect(await screen.findByText(/import committed successfully/i)).toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/import/?dry_run=true"),
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/import/?dry_run=false"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("hides Quick-Log FAB on /profile and /settings, and shows it on /accounts", async () => {
    mockStandardApis();

    const settingsView = renderApp("/settings");
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /quick log transaction/i }),
    ).not.toBeInTheDocument();
    settingsView.unmount();

    const profileView = renderApp("/profile");
    expect(await screen.findByRole("heading", { name: "Profile" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /quick log transaction/i }),
    ).not.toBeInTheDocument();
    profileView.unmount();

    renderApp("/accounts");
    expect(await screen.findByText("Nu Main")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /quick log transaction/i })).toBeInTheDocument();
  });

  it("persists accent preset and formats Net Worth Floor without .00 while saving strict Decimal", async () => {
    let savedFloorBody: string | null = null;
    mockStandardApis((url, init) => {
      if (url.includes("/api/settings/") && init?.method === "PATCH") {
        savedFloorBody = String(init.body ?? "");
        return new Response(
          JSON.stringify({
            net_worth_floor_cop: "12500000.00",
            updated_at: "2026-12-30T00:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return null;
    });

    renderApp("/settings");
    const user = userEvent.setup();

    // Accent color persistence
    await user.click(await screen.findByRole("button", { name: "Slate Blue" }));
    expect(window.localStorage.getItem("ft:accent")).toBe("slate");
    expect(document.documentElement.dataset.accent).toBe("slate");

    // Net Worth Floor displays cleanly without trailing .00
    const floorInput = (await screen.findByLabelText(/net worth floor/i)) as HTMLInputElement;
    expect(floorInput.value).toBe("10,000,000");

    // Editing and submitting sends strict Decimal string without grouping separators
    await user.clear(floorInput);
    await user.type(floorInput, "12,500,000");
    await user.click(screen.getByRole("button", { name: /save floor/i }));

    expect(await screen.findByText(/net worth floor updated/i)).toBeInTheDocument();
    expect(savedFloorBody).toBe(JSON.stringify({ net_worth_floor_cop: "12500000" }));
  });

  it("persists atmosphere preference (ft:atmosphere), syncs data-atmosphere, and localizes labels", async () => {
    mockStandardApis();
    renderApp("/settings");
    const user = userEvent.setup();

    const midnightBtn = await screen.findByRole("button", { name: "Midnight" });
    const twilightBtn = screen.getByRole("button", { name: "Twilight" });
    const obsidianBtn = screen.getByRole("button", { name: "Obsidian" });

    // Default atmosphere is midnight
    expect(document.documentElement.dataset.atmosphere).toBe("midnight");
    expect(midnightBtn).toHaveAttribute("aria-pressed", "true");
    expect(twilightBtn).toHaveAttribute("aria-pressed", "false");
    expect(obsidianBtn).toHaveAttribute("aria-pressed", "false");

    // Switch to Twilight
    await user.click(twilightBtn);
    expect(window.localStorage.getItem("ft:atmosphere")).toBe("twilight");
    expect(document.documentElement.dataset.atmosphere).toBe("twilight");
    expect(twilightBtn).toHaveAttribute("aria-pressed", "true");

    // Switch to Obsidian
    await user.click(obsidianBtn);
    expect(window.localStorage.getItem("ft:atmosphere")).toBe("obsidian");
    expect(document.documentElement.dataset.atmosphere).toBe("obsidian");
    expect(obsidianBtn).toHaveAttribute("aria-pressed", "true");

    // Switch to Spanish and verify localized Atmosphere labels
    await user.click(screen.getByRole("button", { name: "Español" }));
    expect(screen.getByText("Atmósfera")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Medianoche" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Crepúsculo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Obsidiana" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
