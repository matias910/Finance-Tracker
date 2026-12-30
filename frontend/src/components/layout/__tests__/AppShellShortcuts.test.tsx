import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppSettingsProvider } from "../../../lib/appSettings";
import { AppShell } from "../AppShell";

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

function mockShellApi() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/api/auth/me/")) {
      return new Response(JSON.stringify({ authenticated: true, username: "owner", email: "" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/transactions/categories/")) {
      return new Response(JSON.stringify({ expense: ["Food"], income: ["Salary"] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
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
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

function renderShell(initialPath = "/") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, networkMode: "always" } },
  });
  return render(
    <AppSettingsProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route
                path="/"
                element={
                  <div>
                    <input aria-label="Sample text input" type="text" />
                    <textarea aria-label="Sample textarea" />
                    <select aria-label="Sample select">
                      <option value="a">A</option>
                    </select>
                  </div>
                }
              />
              <Route path="/settings" element={<div>Settings view</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </AppSettingsProvider>,
  );
}

describe("AppShell Quick Log header action & keyboard shortcuts", () => {
  beforeEach(() => {
    setNavigatorOnline(true);
    mockShellApi();
  });

  afterEach(() => {
    setNavigatorOnline(true);
    vi.restoreAllMocks();
  });

  it("opens QuickLogDrawer on N and closes cleanly on Escape", async () => {
    renderShell("/");

    // Desktop header Quick Log button is rendered on main routes
    expect(screen.getByRole("button", { name: /^quick log$/i })).toBeEnabled();

    fireEvent.keyDown(window, { key: "n" });
    expect(await screen.findByRole("dialog", { name: /quick log/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /quick log/i })).not.toBeInTheDocument();
    });
  });

  it("opens QuickLogDrawer on Ctrl+K and calls preventDefault", async () => {
    renderShell("/");

    const event = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(await screen.findByRole("dialog", { name: /quick log/i })).toBeInTheDocument();
  });

  it("ignores N and Ctrl+K when focus is inside form fields or when offline", async () => {
    renderShell("/");

    const input = screen.getByLabelText("Sample text input");
    input.focus();
    fireEvent.keyDown(input, { key: "n" });
    fireEvent.keyDown(input, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: /quick log/i })).not.toBeInTheDocument();

    const textarea = screen.getByLabelText("Sample textarea");
    textarea.focus();
    fireEvent.keyDown(textarea, { key: "n" });
    expect(screen.queryByRole("dialog", { name: /quick log/i })).not.toBeInTheDocument();

    const select = screen.getByLabelText("Sample select");
    select.focus();
    fireEvent.keyDown(select, { key: "n" });
    expect(screen.queryByRole("dialog", { name: /quick log/i })).not.toBeInTheDocument();

    // Blur form fields and go offline -> N must not open drawer
    select.blur();
    setNavigatorOnline(false);
    window.dispatchEvent(new Event("offline"));

    fireEvent.keyDown(window, { key: "n" });
    expect(screen.queryByRole("dialog", { name: /quick log/i })).not.toBeInTheDocument();
  });

  it("hides desktop Quick Log button on /settings", () => {
    renderShell("/settings");
    expect(screen.queryByRole("button", { name: /^quick log$/i })).not.toBeInTheDocument();
  });
});
