import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

import { ModalPortal, useAnimatedPresence } from "../../components/motion";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";

interface HealthModalProps {
  open: boolean;
  onClose: () => void;
}

export function HealthModal({ open, onClose }: HealthModalProps) {
  const { mounted, state } = useAnimatedPresence(open, 220);
  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => api.health(),
    enabled: open,
  });

  if (!mounted) return null;

  const isVisible = state === "open";
  const report = healthQuery.data;

  return (
    <ModalPortal>
      <div
        className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
          state === "exiting" ? "pointer-events-none" : ""
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="health-modal-title"
      >
        <div
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 bg-black/65 backdrop-blur-xs transition-opacity duration-[var(--dur-med)] ease-[var(--ease-standard)] ${
            isVisible ? "opacity-100" : "opacity-0"
          }`}
        />
        <div
          className={`relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-hairline-strong bg-surface shadow-2xl transition-[transform,opacity] duration-[var(--dur-med)] ease-[var(--ease-emphasized)] ${
            isVisible ? "scale-100 opacity-100" : "scale-[0.96] opacity-0"
          }`}
        >
          <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <h2 id="health-modal-title" className="text-base font-semibold text-ink">
                Ledger Integrity &amp; Health
              </h2>
              {report && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    report.status === "OK"
                      ? "bg-accent-soft text-positive"
                      : "bg-expense-soft text-expense"
                  }`}
                >
                  {report.status}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close health modal"
              className="rounded-lg p-1 text-muted transition hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {healthQuery.isLoading && (
              <p className="py-8 text-center text-sm text-muted">Running integrity checks...</p>
            )}

            {healthQuery.isError && (
              <p className="rounded-lg border border-expense/30 bg-expense-soft p-3 text-xs text-expense">
                Unable to load health checks.
              </p>
            )}

            {report && (
              <>
                {/* Informational Missing-FX USD banner */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/25 bg-info-soft px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-info">
                    <Info className="h-4 w-4 shrink-0" />
                    <span>
                      USD transactions missing a locked FX rate:{" "}
                      <strong className="tabular-nums">{report.missing_fx_usd_count}</strong>{" "}
                      <span className="opacity-80">(informational — does not trigger WARNING)</span>
                    </span>
                  </div>
                  {report.missing_fx_usd_count > 0 && (
                    <Link
                      to="/transactions?missing_fx=true"
                      onClick={onClose}
                      className="font-semibold text-info underline underline-offset-2 hover:opacity-80"
                    >
                      Review rows
                    </Link>
                  )}
                </div>

                {/* Category reconciliations */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-3.5 py-2.5 text-xs">
                    <span className="text-muted">Expense Category Reconciliation</span>
                    <span
                      className={
                        report.expense_category_reconciliation_ok
                          ? "font-semibold text-positive"
                          : "font-semibold text-expense"
                      }
                    >
                      {report.expense_category_reconciliation_ok ? "PASS" : "FAIL"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-3.5 py-2.5 text-xs">
                    <span className="text-muted">Income Category Reconciliation</span>
                    <span
                      className={
                        report.income_category_reconciliation_ok
                          ? "font-semibold text-positive"
                          : "font-semibold text-expense"
                      }
                    >
                      {report.income_category_reconciliation_ok ? "PASS" : "FAIL"}
                    </span>
                  </div>
                </div>

                {/* 10 Integrity Checks */}
                <div className="space-y-2">
                  <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
                    Integrity Checks ({report.checks.length})
                  </h3>
                  <ul className="divide-y divide-hairline rounded-2xl bg-surface-2">
                    {report.checks.map((check) => (
                      <li key={check.code} className="px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {check.passed ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-positive" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 shrink-0 text-expense" />
                            )}
                            <span className="font-medium text-ink">{check.label}</span>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums ${
                              check.passed
                                ? "bg-accent-soft text-positive"
                                : "bg-expense-soft text-expense"
                            }`}
                          >
                            {check.passed ? "0 issues" : `${check.issue_count} issues`}
                          </span>
                        </div>
                        {check.details.length > 0 && (
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-[11px] text-expense">
                            {check.details.map((detail, idx) => (
                              <li key={idx}>{detail}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
