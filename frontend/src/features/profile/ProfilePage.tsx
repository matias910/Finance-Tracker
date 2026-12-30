import { type FormEvent, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  FileJson,
  Lock,
  LogOut,
  Upload,
} from "lucide-react";

import { api, ApiError } from "../../lib/api";
import { useT } from "../../lib/i18n";
import { invalidateFinanceData } from "../../lib/queryKeys";
import type { UiImportReport } from "../../lib/types";
import { useOnlineStatus } from "../../lib/useOnlineStatus";
import { useAuth } from "../auth/useAuth";

export function ProfilePage() {
  const { user, logoutMutation } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isOffline = !useOnlineStatus();
  const t = useT();

  // Change password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Export state
  const [exportingFormat, setExportingFormat] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // 2-step Import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importReport, setImportReport] = useState<UiImportReport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      }),
  });

  const importMutation = useMutation({
    mutationFn: ({ file, dryRun }: { file: File; dryRun: boolean }) => api.importData(file, dryRun),
    onSuccess: (report) => {
      setImportReport(report);
      setImportError(null);
      if (!report.dry_run) {
        void invalidateFinanceData(queryClient);
      }
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setImportError(err.detail);
      } else {
        setImportError("Import request failed. Please verify the file and try again.");
      }
    },
  });

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPwError("All password fields are required.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      return;
    }

    try {
      await changePasswordMutation.mutateAsync();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess(t("profile.passwordUpdated"));
    } catch (err) {
      if (err instanceof ApiError) {
        setPwError(err.detail);
      } else {
        setPwError("Unable to update password.");
      }
    }
  };

  const handleExport = async (format: "csv" | "json") => {
    if (isOffline || exportingFormat) return;
    setExportError(null);
    setExportingFormat(format);
    try {
      const response = await fetch(`/api/export/?format=${format}`, {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error(`Export failed (${response.status}).`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const fallbackExt = format === "csv" ? "zip" : "json";
      const filename =
        filenameMatch?.[1] ??
        `finance-tracker-export-${new Date().toISOString().slice(0, 10)}.${fallbackExt}`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setExportError("Could not download export. Please check your connection and try again.");
    } finally {
      setExportingFormat(null);
    }
  };

  const handleFileChange = (file: File | null) => {
    setSelectedFile(file);
    setImportReport(null);
    setImportError(null);
  };

  const handleResetImport = () => {
    setSelectedFile(null);
    setImportReport(null);
    setImportError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate("/login", { replace: true });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Account Summary */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("profile.account")}
        </p>
        <div className="mt-3 flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-hairline-strong bg-surface-2 text-sm font-semibold text-ink">
            {(user?.username?.[0] ?? "U").toUpperCase()}
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">{user?.username ?? "Owner"}</h2>
            {user?.email && <p className="text-xs text-muted">{user.email}</p>}
          </div>
        </div>
      </section>

      {/* Change Password */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("profile.security")}
        </p>
        <h3 className="mt-1.5 text-sm font-semibold text-ink">{t("profile.changePassword")}</h3>

        <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3.5 text-xs">
          <div>
            <label htmlFor="pw-current" className="mb-1 block text-muted">
              {t("profile.currentPassword")}
            </label>
            <input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              disabled={isOffline || changePasswordMutation.isPending}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none disabled:opacity-50"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pw-new" className="mb-1 block text-muted">
                {t("profile.newPassword")}
              </label>
              <input
                id="pw-new"
                type="password"
                autoComplete="new-password"
                disabled={isOffline || changePasswordMutation.isPending}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none disabled:opacity-50"
              />
            </div>

            <div>
              <label htmlFor="pw-confirm" className="mb-1 block text-muted">
                {t("profile.confirmPassword")}
              </label>
              <input
                id="pw-confirm"
                type="password"
                autoComplete="new-password"
                disabled={isOffline || changePasswordMutation.isPending}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-ink focus:border-accent focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          {pwError && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {pwError}
            </div>
          )}

          {pwSuccess && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-positive"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{pwSuccess}</span>
            </div>
          )}

          <div className="pt-1">
            <button
              type="submit"
              disabled={isOffline || changePasswordMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Lock className="h-3.5 w-3.5" />
              {changePasswordMutation.isPending
                ? t("profile.updating")
                : t("profile.updatePassword")}
            </button>
          </div>
        </form>
      </section>

      {/* Export Data */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("profile.exportData")}
        </p>
        <p className="mt-1.5 text-xs text-muted">{t("profile.exportDesc")}</p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={isOffline || exportingFormat !== null}
            onClick={() => void handleExport("csv")}
            className="flex items-center gap-3 rounded-xl border border-hairline-strong bg-surface-2 p-3.5 text-left transition hover:border-accent/40 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <FileArchive className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink">
                {exportingFormat === "csv" ? t("profile.exporting") : t("profile.exportCsv")}
              </div>
              <div className="text-[11px] text-muted">accounts, goals, transactions</div>
            </div>
          </button>

          <button
            type="button"
            disabled={isOffline || exportingFormat !== null}
            onClick={() => void handleExport("json")}
            className="flex items-center gap-3 rounded-xl border border-hairline-strong bg-surface-2 p-3.5 text-left transition hover:border-accent/40 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <FileJson className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink">
                {exportingFormat === "json" ? t("profile.exporting") : t("profile.exportJson")}
              </div>
              <div className="text-[11px] text-muted">Full lossless backup</div>
            </div>
          </button>
        </div>

        {exportError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
          >
            {exportError}
          </div>
        )}
      </section>

      {/* Import Data (2-step Dry-Run -> Confirm) */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
          {t("profile.importData")}
        </p>
        <p className="mt-1.5 text-xs text-muted">{t("profile.importDesc")}</p>

        <div className="mt-4 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-hairline-strong bg-surface-2 px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-surface-hover">
              <Upload className="h-3.5 w-3.5 text-accent" />
              <span>{selectedFile ? selectedFile.name : t("profile.selectFile")}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.json"
                aria-label={t("profile.selectFile")}
                disabled={isOffline || importMutation.isPending}
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>

            {selectedFile && (
              <>
                <button
                  type="button"
                  disabled={isOffline || importMutation.isPending}
                  onClick={() => importMutation.mutate({ file: selectedFile, dryRun: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3.5 py-2 text-xs font-medium text-positive transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {importMutation.isPending ? t("profile.previewing") : t("profile.previewImport")}
                </button>

                <button
                  type="button"
                  onClick={handleResetImport}
                  className="rounded-lg px-2.5 py-2 text-xs text-muted hover:text-ink"
                >
                  {t("profile.resetImport")}
                </button>
              </>
            )}
          </div>

          {importError && (
            <div
              role="alert"
              className="rounded-lg border border-expense/30 bg-expense-soft px-3 py-2 text-xs text-expense"
            >
              {importError}
            </div>
          )}

          {importReport && (
            <div className="space-y-3 rounded-xl border border-hairline bg-surface-2 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium text-ink">
                  {importReport.dry_run ? (
                    <AlertTriangle className="h-4 w-4 text-warning" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-positive" />
                  )}
                  {importReport.dry_run ? t("profile.dryRunComplete") : t("profile.importComplete")}
                </span>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-muted">
                  {importReport.detected_format}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div className="rounded-lg border border-hairline bg-surface p-2 text-center">
                  <div className="text-[10px] text-muted">Read</div>
                  <div className="mt-0.5 font-semibold text-ink tabular-nums">
                    {importReport.rows_read}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-2 text-center">
                  <div className="text-[10px] text-muted">Accepted</div>
                  <div className="mt-0.5 font-semibold text-positive tabular-nums">
                    {importReport.rows_accepted}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-2 text-center">
                  <div className="text-[10px] text-muted">Skipped</div>
                  <div className="mt-0.5 font-semibold text-muted tabular-nums">
                    {importReport.rows_skipped}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-2 text-center">
                  <div className="text-[10px] text-muted">Warnings</div>
                  <div className="mt-0.5 font-semibold text-warning tabular-nums">
                    {importReport.warning_count}
                  </div>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-2 text-center">
                  <div className="text-[10px] text-muted">Rejected</div>
                  <div className="mt-0.5 font-semibold text-expense tabular-nums">
                    {importReport.rows_rejected}
                  </div>
                </div>
              </div>

              {importReport.issues.length > 0 && (
                <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-hairline bg-surface p-2.5 text-[11px]">
                  {importReport.issues.map((issue, idx) => (
                    <li
                      key={`${issue.source_file}-${issue.row_number}-${idx}`}
                      className={issue.status === "rejected" ? "text-expense" : "text-warning"}
                    >
                      <span className="font-medium">
                        {issue.source_file} #{issue.row_number}:
                      </span>{" "}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}

              {importReport.dry_run && selectedFile && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={isOffline || importMutation.isPending}
                    onClick={() => importMutation.mutate({ file: selectedFile, dryRun: false })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {importMutation.isPending ? t("profile.importing") : t("profile.confirmImport")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Sign Out */}
      <section className="rounded-xl border border-hairline bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
              {t("profile.session")}
            </p>
            <p className="mt-1 text-xs text-muted">
              {isOffline ? t("common.offlineDisabled") : user?.username}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={logoutMutation.isPending || isOffline}
            className="inline-flex items-center gap-2 rounded-lg border border-hairline-strong bg-surface-2 px-4 py-2 text-xs font-medium text-ink transition hover:border-expense/40 hover:text-expense disabled:cursor-not-allowed disabled:opacity-45"
          >
            <LogOut className="h-3.5 w-3.5" />
            {logoutMutation.isPending ? t("profile.signingOut") : t("profile.signOut")}
          </button>
        </div>
      </section>
    </div>
  );
}
