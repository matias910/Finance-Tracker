export type Currency = "COP" | "USD";

export type AccountType =
  "Bank" | "Savings" | "CDT" | "Cash" | "Receivable" | "Credit Card" | "Liability";

export type TransactionType = "Expense" | "Income" | "Transfer" | "Lend" | "Return";

export type ScheduledTransactionType = "Expense" | "Income" | "Transfer";

export type ScheduledFrequency =
  "once" | "weekly" | "biweekly" | "semimonthly" | "monthly" | "yearly";

export type ScheduledPostingMode = "auto" | "confirm";

export type ScheduledOccurrenceStatus = "pending" | "posted" | "skipped";

export type PeriodPreset = "this_month" | "last_month" | "ytd" | "all_time" | "custom";

export type OverviewGranularity = "weekly" | "monthly" | "quarterly" | "yearly";

export interface AuthUser {
  authenticated: boolean;
  username: string;
  email: string;
}

export interface FxRateSnapshot {
  pair: string;
  rate: string;
  observed_at: string;
  source: string;
  is_manual_override: boolean;
  is_stale: boolean;
  ttl_seconds: number;
  last_error: string | null;
}

export interface Account {
  id: number;
  name: string;
  account_type: AccountType;
  currency: Currency;
  opening_balance: string;
  current_balance: string;
  is_available: boolean;
  include_in_net_worth: boolean;
  is_active: boolean;
  display_order: number;
}

export interface AccountWritePayload {
  name: string;
  account_type: AccountType;
  currency: Currency;
  opening_balance?: string;
  is_available?: boolean;
  include_in_net_worth?: boolean;
  is_active?: boolean;
  display_order?: number;
}

export interface Transaction {
  id: number;
  date: string;
  transaction_type: TransactionType;
  from_account: number | null;
  from_account_name: string | null;
  to_account: number | null;
  to_account_name: string | null;
  category: string;
  description: string;
  amount: string;
  currency: Currency;
  goal: number | null;
  goal_name: string | null;
  fx_rate: string | null;
  fx_rate_is_locked: boolean;
  cop_equivalent: string;
  transfer_id: string;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface DailySummary {
  cop_net: string | null;
  usd_net: string | null;
}

export interface TransactionListResponse extends PaginatedResponse<Transaction> {
  daily_summaries?: Record<string, DailySummary>;
}

export interface TransactionWritePayload {
  date: string;
  transaction_type: TransactionType;
  from_account?: number | null;
  to_account?: number | null;
  category?: string;
  description?: string;
  amount: string;
  currency: Currency;
  goal?: number | null;
  fx_rate?: string | null;
  transfer_id?: string;
}

export interface FxTransferPayload {
  date: string;
  from_account: number;
  to_account: number;
  from_amount: string;
  to_amount: string;
  fx_rate: string;
  description?: string;
  goal?: number | null;
  transfer_id?: string;
}

export interface TransactionCategories {
  expense: string[];
  income: string[];
}

export interface GoalMetrics {
  id: number;
  name: string;
  currency: Currency;
  deadline: string;
  target_amount: string;
  reserved: string;
  spent: string;
  progress: string;
  remaining: string;
  progress_pct: string;
  req_monthly: string;
  target_cop: string;
  remaining_cop: string;
  icon?: string;
  color?: string;
}

export interface GoalWritePayload {
  name: string;
  target_amount: string;
  currency: Currency;
  deadline: string;
  icon?: string;
  color?: string;
}

export interface IntegrityCheck {
  code: string;
  label: string;
  passed: boolean;
  issue_count: number;
  details: string[];
}

export interface HealthReport {
  status: "OK" | "WARNING";
  checks: IntegrityCheck[];
  expense_category_reconciliation_ok: boolean;
  income_category_reconciliation_ok: boolean;
  missing_fx_usd_count: number;
}

export type CategoryCapStatus = "ok" | "warning" | "exceeded";

export interface CategoryBreakdownRow {
  category: string;
  amount_cop: string;
  pct: string;
  cap_limit_cop?: string | null;
  cap_pct?: string | null;
  cap_remaining_cop?: string | null;
  cap_status?: CategoryCapStatus | null;
}

export interface CashReality {
  available_cop: string;
  active_goals_reserved_cop: string;
  upcoming_scheduled_expenses_cop: string;
  upcoming_scheduled_count: number;
  uncommitted_cop: string;
  active_goals_monthly_pace_cop: string;
}

export interface CategoryCap {
  id: number;
  category: string;
  monthly_limit_cop: string;
  created_at: string;
  updated_at: string;
}

export interface CategoryCapWritePayload {
  category: string;
  monthly_limit_cop: string;
}

export interface MonthlyNetWorthPoint {
  year: number;
  month: number;
  label: string;
  month_end: string;
  cop_total: string;
  usd_total: string;
  net_worth_cop: string;
}

export interface MonthlyOverviewRow {
  year: number;
  month: number;
  label: string;
  period_start: string;
  period_end: string;
  income_cop: string;
  expenses_cop: string;
}

export interface PeriodCashFlow {
  start_date: string | null;
  end_date: string | null;
  income_cop: string;
  expenses_cop: string;
  period_savings_cop: string;
  savings_rate_pct: string;
  saved_share_pct: string;
  spent_share_pct: string;
  transaction_count: number;
}

export interface CurrentPosition {
  cop_total: string;
  usd_total: string;
  usd_value_cop: string;
  net_worth_cop: string;
  cop_share_pct: string;
  usd_share_pct: string;
  available_cop: string;
  net_worth_floor_cop: string;
  buffer_cop: string;
  floor_status: "SAFE" | "WARNING";
  reference_rate: string;
}

export interface DashboardReport {
  period: {
    preset: PeriodPreset;
    start_date: string | null;
    end_date: string | null;
  };
  fx: FxRateSnapshot;
  health: {
    status: "OK" | "WARNING";
    failing_check_count: number;
    missing_fx_usd_count: number;
  };
  current_position: CurrentPosition;
  cash_reality?: CashReality;
  spending_by_category: CategoryBreakdownRow[];
  income_by_category: CategoryBreakdownRow[];
  net_worth_evolution: MonthlyNetWorthPoint[];
  overview_granularity: OverviewGranularity;
  monthly_overview: MonthlyOverviewRow[];
  period_cash_flow: PeriodCashFlow;
  active_goals: GoalMetrics[];
  pending_scheduled_count?: number;
}

export interface FinanceSettings {
  net_worth_floor_cop: string;
  updated_at: string;
}

export interface SyncVersionResponse {
  version: number;
}

export interface UiImportIssue {
  source_file: string;
  row_number: number;
  status: string;
  message: string;
}

export interface UiImportReport {
  dry_run: boolean;
  detected_format: string;
  batch_id: number | null;
  rows_read: number;
  rows_accepted: number;
  rows_rejected: number;
  rows_skipped: number;
  warning_count: number;
  truncated_logs: boolean;
  issues: UiImportIssue[];
}

export interface SheetsStatusResponse {
  configured: boolean;
}

export interface SheetsTestPingResponse {
  configured: boolean;
  ok: boolean;
  status_code: number | null;
  detail: string;
}

export interface ScheduledTransaction {
  id: number;
  name: string;
  transaction_type: ScheduledTransactionType;
  from_account: number | null;
  from_account_name: string | null;
  to_account: number | null;
  to_account_name: string | null;
  category: string;
  goal: number | null;
  goal_name: string | null;
  description: string;
  amount: string;
  currency: Currency;
  fx_rate: string | null;
  frequency: ScheduledFrequency;
  day_of_month: number | null;
  second_day_of_month: number | null;
  start_date: string;
  next_run_date: string | null;
  end_date: string | null;
  posting_mode: ScheduledPostingMode;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduledOccurrence {
  id: number;
  rule_id: number;
  rule_name: string;
  scheduled_date: string;
  status: ScheduledOccurrenceStatus;
  transaction: number | null;
  resolved_at: string | null;
  transaction_type: ScheduledTransactionType;
  from_account: number | null;
  from_account_name: string | null;
  to_account: number | null;
  to_account_name: string | null;
  category: string;
  goal: number | null;
  goal_name: string | null;
  description: string;
  amount: string;
  currency: Currency;
  fx_rate: string | null;
  frequency: ScheduledFrequency;
}

export interface ScheduledListResponse {
  rules: ScheduledTransaction[];
  pending_occurrences: ScheduledOccurrence[];
  pending_count: number;
}

export interface ScheduledWritePayload {
  name: string;
  transaction_type: ScheduledTransactionType;
  from_account?: number | null;
  to_account?: number | null;
  category?: string;
  goal?: number | null;
  description?: string;
  amount: string;
  currency: Currency;
  fx_rate?: string | null;
  frequency: ScheduledFrequency;
  day_of_month?: number | null;
  second_day_of_month?: number | null;
  start_date: string;
  end_date?: string | null;
  posting_mode?: ScheduledPostingMode;
  is_active?: boolean;
}

export interface ScheduledOccurrenceConfirmPayload {
  amount?: string;
  date?: string;
  fx_rate?: string | null;
  description?: string;
}
