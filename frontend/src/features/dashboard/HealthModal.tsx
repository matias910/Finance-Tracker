import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

import { api } from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";

interface HealthModalProps {
  open: boolean;
  onClose: () => void;
}

export function HealthModal({ open, onClose }: HealthModalProps) {
  const healthQuery = useQuery({
    queryKey: queryKeys.health,
    queryFn: () => api.health(),
    enabled: open,
  });

  if (!open) return null;

  const report = healthQuery.data;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="health-modal-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#111619] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 id="health-modal-title" className="text-base font-semibold text-slate-100">
              Ledger Integrity &amp; Health
            </h2>
            {report && (
              <span
                className={`rounded px-2 py-0.5 text-xs font-bold ${
                  report.status === "OK"
                    ? "bg-[#b7e4c7] text-[#092112]"
                    : "bg-rose-400/90 text-rose-950"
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
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {healthQuery.isLoading && (
            <p className="py-8 text-center text-sm text-slate-400">Running integrity checks...</p>
          )}

          {healthQuery.isError && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              Unable to load health checks.
            </p>
          )}

          {report && (
            <>
              {/* Informational Missing-FX USD banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 text-sky-200">
                  <Info className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>
                    USD transactions missing a locked FX rate:{" "}
                    <strong className="tabular-nums">{report.missing_fx_usd_count}</strong>{" "}
                    <span className="text-sky-300/80">
                      (informational — does not trigger WARNING)
                    </span>
                  </span>
                </div>
                {report.missing_fx_usd_count > 0 && (
                  <Link
                    to="/transactions?missing_fx=true"
                    onClick={onClose}
                    className="font-semibold text-sky-300 underline decoration-sky-400/50 underline-offset-2 hover:text-sky-200"
                  >
                    Review rows
                  </Link>
                )}
              </div>

              {/* Category reconciliations */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c1114] px-3 py-2 text-xs">
                  <span className="text-slate-300">Expense Category Reconciliation</span>
                  <span
                    className={
                      report.expense_category_reconciliation_ok
                        ? "font-semibold text-emerald-400"
                        : "font-semibold text-rose-400"
                    }
                  >
                    {report.expense_category_reconciliation_ok ? "PASS" : "FAIL"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0c1114] px-3 py-2 text-xs">
                  <span className="text-slate-300">Income Category Reconciliation</span>
                  <span
                    className={
                      report.income_category_reconciliation_ok
                        ? "font-semibold text-emerald-400"
                        : "font-semibold text-rose-400"
                    }
                  >
                    {report.income_category_reconciliation_ok ? "PASS" : "FAIL"}
                  </span>
                </div>
              </div>

              {/* 10 Integrity Checks */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Integrity Checks ({report.checks.length})
                </h3>
                <ul className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0c1114]">
                  {report.checks.map((check) => (
                    <li key={check.code} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {check.passed ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                          )}
                          <span className="font-medium text-slate-200">{check.label}</span>
                        </div>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                            check.passed
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {check.passed ? "0 issues" : `${check.issue_count} issues`}
                        </span>
                      </div>
                      {check.details.length > 0 && (
                        <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-[11px] text-rose-300/90">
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
  );
}
