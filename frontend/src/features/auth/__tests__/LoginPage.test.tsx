import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginPage } from "../LoginPage";

function renderLogin() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Dashboard Home</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LoginPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("bootstraps CSRF and signs in on valid credentials", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/auth/me/")) {
        return new Response(JSON.stringify({ detail: "Auth required" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/auth/csrf/")) {
        document.cookie = "csrftoken=test-csrf-token";
        return new Response(JSON.stringify({ detail: "CSRF cookie set." }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/auth/login/")) {
        return new Response(JSON.stringify({ authenticated: true, username: "owner", email: "" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/username/i), "owner");
    await user.type(screen.getByLabelText(/password/i), "SecretPass123!");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText("Dashboard Home")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/csrf/",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("shows rate-limit error on 429 response", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/auth/me/")) {
        return new Response(JSON.stringify({ detail: "Auth required" }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/auth/csrf/")) {
        document.cookie = "csrftoken=test-csrf-token";
        return new Response(JSON.stringify({ detail: "CSRF cookie set." }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/api/auth/login/")) {
        return new Response(JSON.stringify({ detail: "Request was throttled." }), {
          status: 429,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderLogin();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/username/i), "owner");
    await user.type(screen.getByLabelText(/password/i), "wrong");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/throttled/i);
  });
});
