import { clearReadOnlyApiCache } from "./pwa";
import type {
  Account,
  AccountWritePayload,
  AuthUser,
  CategoryCap,
  CategoryCapWritePayload,
  DashboardReport,
  FinanceSettings,
  FxRateSnapshot,
  FxTransferPayload,
  GoalMetrics,
  GoalWritePayload,
  HealthReport,
  OverviewGranularity,
  PaginatedResponse,
  PeriodPreset,
  ScheduledListResponse,
  ScheduledOccurrence,
  ScheduledOccurrenceConfirmPayload,
  ScheduledTransaction,
  ScheduledWritePayload,
  SheetsStatusResponse,
  SheetsTestPingResponse,
  SyncVersionResponse,
  Transaction,
  TransactionCategories,
  TransactionWritePayload,
  UiImportReport,
} from "./types";

export class ApiError extends Error {
  status: number;
  detail: string;
  fieldErrors: Record<string, string[]>;

  constructor(status: number, detail: string, fieldErrors: Record<string, string[]> = {}) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
  }
}

export function getCookie(name: string): string | null {
  if (typeof document === "undefined" || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(";");
  for (const raw of cookies) {
    const trimmed = raw.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

export async function ensureCsrfCookie(): Promise<string | null> {
  const existing = getCookie("csrftoken");
  if (existing) {
    return existing;
  }
  await fetch("/api/auth/csrf/", {
    method: "GET",
    credentials: "include",
  });
  return getCookie("csrftoken");
}

function parseErrorPayload(
  status: number,
  payload: unknown,
): { detail: string; fieldErrors: Record<string, string[]> } {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.detail === "string") {
      return { detail: obj.detail, fieldErrors: {} };
    }
    if (Array.isArray(obj.detail)) {
      return { detail: obj.detail.map(String).join(" "), fieldErrors: {} };
    }
    const fieldErrors: Record<string, string[]> = {};
    const messages: string[] = [];
    for (const [key, val] of Object.entries(obj)) {
      if (Array.isArray(val)) {
        const list = val.map(String);
        fieldErrors[key] = list;
        messages.push(`${key}: ${list.join(", ")}`);
      } else if (typeof val === "string") {
        fieldErrors[key] = [val];
        messages.push(`${key}: ${val}`);
      }
    }
    if (messages.length > 0) {
      return { detail: messages.join(" • "), fieldErrors };
    }
  }
  if (status === 429) {
    return {
      detail: "Too many login attempts. Please wait a minute and try again.",
      fieldErrors: {},
    };
  }
  return { detail: `Request failed (${status}).`, fieldErrors: {} };
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (method !== "GET") {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new ApiError(0, "Offline — changes require a network connection.");
    }
    const csrfToken = await ensureCsrfCookie();
    if (csrfToken) {
      headers["X-CSRFToken"] = csrfToken;
    }
  }

  const response = await fetch(path, {
    method,
    credentials: "include",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    data = await response.json();
  }

  if (!response.ok) {
    if (response.status === 401) {
      void clearReadOnlyApiCache();
    }
    const parsed = parseErrorPayload(response.status, data);
    throw new ApiError(response.status, parsed.detail, parsed.fieldErrors);
  }

  return data as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      search.set(k, String(v));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const api = {
  // Auth
  csrf: () => apiFetch<{ detail: string }>("/api/auth/csrf/"),
  me: () => apiFetch<AuthUser>("/api/auth/me/"),
  login: (username: string, password: string) =>
    apiFetch<AuthUser>("/api/auth/login/", { method: "POST", body: { username, password } }),
  logout: () => apiFetch<{ detail: string }>("/api/auth/logout/", { method: "POST" }),
  changePassword: (payload: {
    current_password: string;
    new_password: string;
    confirm_password: string;
  }) =>
    apiFetch<{ detail: string }>("/api/auth/change-password/", { method: "POST", body: payload }),

  // Dashboard, Health & Settings
  dashboard: (params: {
    period: PeriodPreset;
    start_date?: string;
    end_date?: string;
    overview_granularity?: OverviewGranularity;
  }) => apiFetch<DashboardReport>(`/api/dashboard/${buildQuery(params)}`),
  health: () => apiFetch<HealthReport>("/api/health/"),
  getSettings: () => apiFetch<FinanceSettings>("/api/settings/"),
  updateSettings: (net_worth_floor_cop: string) =>
    apiFetch<FinanceSettings>("/api/settings/", {
      method: "PATCH",
      body: { net_worth_floor_cop },
    }),

  // FX
  fxCurrent: () => apiFetch<FxRateSnapshot>("/api/fx/current/"),
  fxRefresh: () => apiFetch<FxRateSnapshot>("/api/fx/refresh/", { method: "POST" }),
  fxSetOverride: (rate: string) =>
    apiFetch<FxRateSnapshot>("/api/fx/override/", { method: "PUT", body: { rate } }),
  fxClearOverride: () => apiFetch<FxRateSnapshot>("/api/fx/override/", { method: "DELETE" }),

  // Accounts
  listAccounts: () => apiFetch<Account[]>("/api/accounts/"),
  createAccount: (payload: AccountWritePayload) =>
    apiFetch<Account>("/api/accounts/", { method: "POST", body: payload }),
  updateAccount: (id: number, payload: Partial<AccountWritePayload>) =>
    apiFetch<Account>(`/api/accounts/${id}/`, { method: "PATCH", body: payload }),
  deleteAccount: (id: number) => apiFetch<void>(`/api/accounts/${id}/`, { method: "DELETE" }),

  // Transactions
  listTransactions: (params: {
    limit?: number;
    offset?: number;
    date_from?: string;
    date_to?: string;
    transaction_type?: string;
    account_id?: string;
    currency?: string;
    category?: string;
    goal_id?: string;
    missing_fx?: string;
    search?: string;
  }) => apiFetch<PaginatedResponse<Transaction>>(`/api/transactions/${buildQuery(params)}`),
  createTransaction: (payload: TransactionWritePayload) =>
    apiFetch<Transaction>("/api/transactions/", { method: "POST", body: payload }),
  updateTransaction: (id: number, payload: Partial<TransactionWritePayload>) =>
    apiFetch<Transaction>(`/api/transactions/${id}/`, { method: "PATCH", body: payload }),
  deleteTransaction: (id: number, deleteLinked = false) =>
    apiFetch<void>(`/api/transactions/${id}/${deleteLinked ? "?delete_linked=true" : ""}`, {
      method: "DELETE",
    }),
  createFxTransfer: (payload: FxTransferPayload) =>
    apiFetch<{ transfer_id: string; outgoing: Transaction; incoming: Transaction }>(
      "/api/transactions/fx-transfer/",
      { method: "POST", body: payload },
    ),
  transactionCategories: () => apiFetch<TransactionCategories>("/api/transactions/categories/"),

  // Scheduled & Recurring Transactions (V2 Milestone 7.1)
  listScheduled: () => apiFetch<ScheduledListResponse>("/api/scheduled/"),
  createScheduled: (payload: ScheduledWritePayload) =>
    apiFetch<ScheduledTransaction>("/api/scheduled/", { method: "POST", body: payload }),
  updateScheduled: (id: number, payload: Partial<ScheduledWritePayload>) =>
    apiFetch<ScheduledTransaction>(`/api/scheduled/${id}/`, { method: "PATCH", body: payload }),
  deleteScheduled: (id: number) => apiFetch<void>(`/api/scheduled/${id}/`, { method: "DELETE" }),
  confirmScheduledOccurrence: (id: number, payload: ScheduledOccurrenceConfirmPayload = {}) =>
    apiFetch<{ occurrence: ScheduledOccurrence; transaction: Transaction }>(
      `/api/scheduled/occurrences/${id}/confirm/`,
      { method: "POST", body: payload },
    ),
  skipScheduledOccurrence: (id: number) =>
    apiFetch<ScheduledOccurrence>(`/api/scheduled/occurrences/${id}/skip/`, { method: "POST" }),

  // Goals
  listGoals: () => apiFetch<GoalMetrics[]>("/api/goals/"),
  createGoal: (payload: GoalWritePayload) =>
    apiFetch<GoalMetrics>("/api/goals/", { method: "POST", body: payload }),
  updateGoal: (id: number, payload: Partial<GoalWritePayload>) =>
    apiFetch<GoalMetrics>(`/api/goals/${id}/`, { method: "PATCH", body: payload }),
  deleteGoal: (id: number) => apiFetch<void>(`/api/goals/${id}/`, { method: "DELETE" }),

  // Optional Soft Category Caps (V2 Milestone 7.2)
  listCategoryCaps: () => apiFetch<CategoryCap[]>("/api/category-caps/"),
  upsertCategoryCap: (payload: CategoryCapWritePayload) =>
    apiFetch<CategoryCap>("/api/category-caps/", { method: "POST", body: payload }),
  updateCategoryCap: (id: number, payload: Partial<CategoryCapWritePayload>) =>
    apiFetch<CategoryCap>(`/api/category-caps/${id}/`, { method: "PATCH", body: payload }),
  deleteCategoryCap: (id: number) =>
    apiFetch<void>(`/api/category-caps/${id}/`, { method: "DELETE" }),

  // Live Sync
  syncVersion: () => apiFetch<SyncVersionResponse>("/api/sync-version/"),

  // Import (2-step dry-run / commit)
  importData: async (file: File, dryRun: boolean): Promise<UiImportReport> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new ApiError(0, "Offline — changes require a network connection.");
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    const csrfToken = await ensureCsrfCookie();
    if (csrfToken) {
      headers["X-CSRFToken"] = csrfToken;
    }
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`/api/import/?dry_run=${dryRun ? "true" : "false"}`, {
      method: "POST",
      credentials: "include",
      headers,
      body: form,
    });
    let data: unknown = null;
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      data = await response.json();
    }
    if (!response.ok) {
      const parsed = parseErrorPayload(response.status, data);
      throw new ApiError(response.status, parsed.detail, parsed.fieldErrors);
    }
    return data as UiImportReport;
  },

  // Google Sheets Mirror Integration
  sheetsStatus: () => apiFetch<SheetsStatusResponse>("/api/integrations/sheets-status/"),
  sheetsTestPing: () =>
    apiFetch<SheetsTestPingResponse>("/api/integrations/sheets-test/", { method: "POST" }),
};
