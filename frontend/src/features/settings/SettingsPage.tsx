import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Send,
} from "lucide-react";

import { api } from "../../lib/api";
import {
  useAppSettings,
  useFormatters,
  type LanguagePreference,
  type ThemePreference,
} from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import type { DateFormatPreference, NumberFormatPreference } from "../../lib/money";
import { invalidateFinanceData, queryKeys } from "../../lib/queryKeys";
import type { SheetsTestPingResponse } from "../../lib/types";
import { useOnlineStatus } from "../../lib/useOnlineStatus";

export function SettingsPage() {
  const queryClient = useQueryClient();
  const isOffline = !useOnlineStatus();
  const t = useT();
  const fmt = useFormatters();
  const {
    theme,
    setTheme,
    language,
    setLanguage,
    discreetMode,
    setDiscreetMode,
    numberFormat,
    setNumberFormat,
    dateFormat,
    setDateFormat,
  } = useAppSettings();

  // Queries
  const settingsQuery = useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => api.getSettings(),
  });
  const fxQuery = useQuery({
    queryKey: queryKeys.fx,
    queryFn: () => api.fxCurrent(),
  });
  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => api.health(),
  });
  const sheetsStatusQuery = useQuery({
    queryKey: queryKeys.sheetsStatus,
    queryFn: () => api.sheetsStatus(),
  });

  // Local form state
  const [floorDraft, setFloorDraft] = useState<string | null>(null);
  const [floorMsg, setFloorMsg] = useState<string | null>(null);
  const [floorErr, setFloorErr] = useState<string | null>(null);

  const [fxOverrideInput, setFxOverrideInput] = useState("");
  const [fxError, setFxError] = useState<string | null>(null);

  const [checksExpanded, setChecksExpanded] = useState(false);
  const [pingResult, setPingResult] = useState<SheetsTestPingResponse | null>(null);

  // Mutations
  const floorMutation = useMutation({
    mutationFn: (floor: string) => api.updateSettings(floor),
    onSuccess: () => {
      setFloorErr(null);
      setFloorMsg(t("settings.floorSaved"));
      setFloorDraft(null);
      return invalidateFinanceData(queryClient);
    },
    onError: () => setFloorErr("Failed to update Net Worth Floor."),
  });

  const fxRefreshMutation = useMutation({
    mutationFn: () => api.fxRefresh(),
    onSuccess: () => {
      setFxError(null);
      return invalidateFinanceData(queryClient);
    },
    onError: () => setFxError("Failed to refresh live FX rate."),
  });

  const fxOverrideMutation = useMutation({
    mutationFn: (rate: string) => api.fxSetOverride(rate),
    onSuccess: () => {
      setFxError(null);
      setFxOverrideInput("");
      return invalidateFinanceData(queryClient);
    },
    onError: () => setFxError("Failed to set manual FX override."),
  });

  const fxClearMutation = useMutation({
    mutationFn: () => api.fxClearOverride(),
    onSuccess: () => {
      setFxError(null);
      return invalidateFinanceData(queryClient);
    },
    onError: () => setFxError("Failed to clear FX override."),
  });

  const sheetsPingMutation = useMutation({
    mutationFn: () => api.sheetsTestPing(),
    onSuccess: (res) => setPingResult(res),
    onError: () =>
      setPingResult({
        configured: Boolean(sheetsStatusQuery.data?.configured),
        ok: false,
        status_code: null,
        detail: "Failed to contact Sheets test endpoint.",
      }),
  });

  const effectiveFloor = floorDraft ?? settingsQuery.data?.net_worth_floor_cop ?? "";

  const handleFloorSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFloorMsg(null);
    setFloorErr(null);
    const cleaned = effectiveFloor.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      setFloorErr("Enter a valid non-negative COP amount.");
      return;
    }
    floorMutation.mutate(cleaned);
  };

  const handleFxOverrideSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFxError(null);
    const cleaned = fxOverrideInput.trim();
    if (!/^\d+(\.\d{1,6})?$/.test(cleaned) || Number(cleaned) <= 0) {
      setFxError("Enter a positive USD/COP rate (up to 6 decimals).");
      return;
    }
    fxOverrideMutation.mutate(cleaned);
  };

  const themeOptions: { value: ThemePreference; label: string }[] = [
    { value: "dark", label: t("settings.theme.dark") },
    { value: "light", label: t("settings.theme.light") },
    { value: "system", label: t("settings.theme.system") },
  ];

  const langOptions: { value: LanguagePreference; label: string }[] = [
    { value: "en", label: "English" },
    { value: "es", label: "Español" },
  ];

  const numOptions: { value: NumberFormatPreference; label: string }[] = [
    { value: "comma", label: "1,000,000" },
    { value: "dot", label: "1.000.000" },
  ];

  const dateOptions: { value: DateFormatPreference; label: string }[] = [
    { value: "YYYY-MM-DD", label: "YYYY-MM-DD" },
    { value: "DD/MM/YYYY", label: "DD/MM/YYYY" },
  ];

  const health = healthQuery.data;
  const fx = fxQuery.data;
  const sheetsConfigured = sheetsStatusQuery.data?.configured ?? false;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Appearance & Language */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("settings.appearance")}
        </p>

        {/* Theme */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">{t("settings.theme")}</p>
            <p className="text-xs text-muted">{t("settings.themeDesc")}</p>
          </div>
          <div className="inline-flex rounded-lg border border-hairline bg-surface-2 p-1">
            {themeOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTheme(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  theme === opt.value ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Language */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-5">
          <div>
            <p className="text-sm font-medium text-ink">{t("settings.language")}</p>
            <p className="text-xs text-muted">{t("settings.languageDesc")}</p>
          </div>
          <div className="inline-flex rounded-lg border border-hairline bg-surface-2 p-1">
            {langOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLanguage(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  language === opt.value ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Discreet Mode */}
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-hairline pt-5">
          <div>
            <p className="text-sm font-medium text-ink">{t("settings.discreetMode")}</p>
            <p className="text-xs text-muted">{t("settings.discreetDesc")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label={t("settings.discreetMode")}
            aria-checked={discreetMode}
            onClick={() => setDiscreetMode(!discreetMode)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
              discreetMode ? "bg-accent" : "bg-track"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                discreetMode ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>
      </section>

      {/* Number & Date Formatting */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("settings.formatting")}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink">{t("settings.numberFormat")}</p>
          <div className="inline-flex rounded-lg border border-hairline bg-surface-2 p-1">
            {numOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setNumberFormat(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition ${
                  numberFormat === opt.value ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
          <p className="text-sm font-medium text-ink">{t("settings.dateFormat")}</p>
          <div className="inline-flex rounded-lg border border-hairline bg-surface-2 p-1">
            {dateOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDateFormat(opt.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition ${
                  dateFormat === opt.value ? "bg-accent text-white" : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-2 px-3.5 py-2.5 text-xs text-muted">
          <span>{t("settings.preview")}</span>
          <span className="font-medium text-ink tabular-nums">
            {fmt.cop("12500000")} · {fmt.usd("1234.50")} · {fmt.date("2026-12-30")}
          </span>
        </div>
      </section>

      {/* Financial Preferences (Net Worth Floor + USD/COP FX) */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("settings.financial")}
        </p>

        {/* Net Worth Floor */}
        <form onSubmit={handleFloorSubmit} className="mt-4 space-y-2 text-xs">
          <label htmlFor="settings-floor" className="block text-sm font-medium text-ink">
            {t("settings.netWorthFloor")}
          </label>
          <div className="flex gap-2">
            <input
              id="settings-floor"
              type="text"
              inputMode="decimal"
              disabled={isOffline || floorMutation.isPending}
              value={effectiveFloor}
              onChange={(e) => {
                setFloorDraft(e.target.value);
                setFloorMsg(null);
              }}
              className="flex-1 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink tabular-nums focus:border-accent focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isOffline || floorMutation.isPending}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t("settings.saveFloor")}
            </button>
          </div>
          {floorMsg && <p className="text-positive">{floorMsg}</p>}
          {floorErr && <p className="text-expense">{floorErr}</p>}
        </form>

        {/* USD/COP FX Controls */}
        <div className="mt-5 space-y-3 border-t border-hairline pt-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-ink">{t("settings.fxRate")}</p>
              {fx && (
                <p className="mt-0.5 text-[11px] text-muted">
                  {fx.source} · {new Date(fx.observed_at).toLocaleString()}
                </p>
              )}
            </div>
            {fx && (
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-ink tabular-nums">
                  {fmt.fxRate(fx.rate)}
                </span>
                {fx.is_manual_override && (
                  <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-medium text-info">
                    Manual
                  </span>
                )}
                {fx.is_stale && (
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
                    Stale
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isOffline || fxRefreshMutation.isPending}
              onClick={() => fxRefreshMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-xs font-medium text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${fxRefreshMutation.isPending ? "animate-spin" : ""}`}
              />
              {t("settings.refreshLive")}
            </button>

            {fx?.is_manual_override && (
              <button
                type="button"
                disabled={isOffline || fxClearMutation.isPending}
                onClick={() => fxClearMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-medium text-warning transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t("settings.clearOverride")}
              </button>
            )}
          </div>

          <form onSubmit={handleFxOverrideSubmit} className="flex gap-2">
            <input
              type="text"
              inputMode="decimal"
              aria-label={t("settings.manualOverride")}
              placeholder={t("settings.manualOverride")}
              disabled={isOffline || fxOverrideMutation.isPending}
              value={fxOverrideInput}
              onChange={(e) => setFxOverrideInput(e.target.value)}
              className="flex-1 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink placeholder:text-subtle tabular-nums focus:border-accent focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isOffline || fxOverrideMutation.isPending}
              className="rounded-lg border border-hairline-strong bg-surface-2 px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t("settings.applyOverride")}
            </button>
          </form>
          {fxError && <p className="text-expense">{fxError}</p>}
        </div>
      </section>

      {/* System Integrity & Google Sheets Mirror */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("settings.systemStatus")}
        </p>

        {/* Health */}
        <div className="mt-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-medium text-ink">{t("settings.healthTitle")}</span>
              {health && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    health.status === "OK"
                      ? "bg-accent-soft text-positive"
                      : "bg-expense-soft text-expense"
                  }`}
                >
                  {health.status}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isOffline || healthQuery.isFetching}
                onClick={() => void healthQuery.refetch()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${healthQuery.isFetching ? "animate-spin" : ""}`}
                />
                {healthQuery.isFetching ? t("settings.verifying") : t("settings.reverify")}
              </button>

              {health && (
                <button
                  type="button"
                  onClick={() => setChecksExpanded((prev) => !prev)}
                  aria-label="Toggle integrity check details"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted hover:text-ink"
                >
                  {checksExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
          </div>

          {health && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-2 px-3.5 py-2.5 text-[11px] text-muted">
              <span>
                {health.checks.filter((c) => c.passed).length}/{health.checks.length} checks passing
                · Missing locked FX (USD):{" "}
                <strong className="text-ink tabular-nums">{health.missing_fx_usd_count}</strong>
              </span>
              {health.missing_fx_usd_count > 0 && (
                <Link
                  to="/transactions?missing_fx=true"
                  className="font-medium text-info underline underline-offset-2"
                >
                  Review rows
                </Link>
              )}
            </div>
          )}

          {health && checksExpanded && (
            <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-surface-2">
              {health.checks.map((check) => (
                <li key={check.code} className="flex items-center justify-between px-3.5 py-2">
                  <span className="flex items-center gap-2 text-ink">
                    {check.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-expense" />
                    )}
                    {check.label}
                  </span>
                  <span
                    className={`tabular-nums ${check.passed ? "text-positive" : "text-expense"}`}
                  >
                    {check.passed ? "0 issues" : `${check.issue_count} issues`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Google Sheets Mirror */}
        <div className="mt-5 space-y-3 border-t border-hairline pt-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-medium text-ink">{t("settings.sheetsTitle")}</span>
              {!sheetsStatusQuery.isLoading && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    sheetsConfigured ? "bg-accent-soft text-positive" : "bg-surface-2 text-muted"
                  }`}
                >
                  {sheetsConfigured
                    ? t("settings.sheetsConnected")
                    : t("settings.sheetsNotConfigured")}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={isOffline || !sheetsConfigured || sheetsPingMutation.isPending}
              onClick={() => sheetsPingMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {sheetsPingMutation.isPending
                ? t("settings.sheetsPinging")
                : t("settings.sheetsTestPing")}
            </button>
          </div>

          {pingResult && (
            <div
              role="status"
              className={`rounded-lg border px-3 py-2 text-xs ${
                pingResult.ok
                  ? "border-accent/30 bg-accent-soft text-positive"
                  : "border-expense/30 bg-expense-soft text-expense"
              }`}
            >
              {pingResult.detail}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
