import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { useFormatters } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { useT } from "../../lib/i18n";
import { clampPctForCss, isZeroMoney } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CategoryTableCardProps {
  title: string;
  rows: CategoryBreakdownRow[];
  transactionType?: "Expense" | "Income";
  headerRight?: ReactNode;
  staggerIndex?: number;
}

export function CategoryTableCard({
  title,
  rows,
  transactionType,
  headerRight,
  staggerIndex,
}: CategoryTableCardProps) {
  const fmt = useFormatters();
  const t = useT();
  const navigate = useNavigate();

  const handleRowClick = (category: string) => {
    const params = new URLSearchParams();
    params.set("category", category);
    if (transactionType) {
      params.set("type", transactionType);
    }
    navigate(`/transactions?${params.toString()}`);
  };

  return (
    <DashboardCard title={title} headerRight={headerRight} staggerIndex={staggerIndex}>
      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-subtle">
          No categories recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-hairline text-[10px] font-medium uppercase tracking-wider text-subtle">
                <th className="pb-2 text-left">Category</th>
                <th className="pb-2 text-right">Amount</th>
                <th className="pb-2 text-right">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.map((row) => {
                const isZero = isZeroMoney(row.amount_cop);
                const badge = getCategoryIconBadge(row.category);
                const Icon = badge.icon;
                const drilldownLabel = `${t("dash.categoryDrilldown")} ${row.category}`;
                const hasCap = Boolean(row.cap_limit_cop && row.cap_pct != null);
                const capBarColor =
                  row.cap_status === "exceeded"
                    ? "bg-expense"
                    : row.cap_status === "warning"
                      ? "bg-warning"
                      : "bg-accent";
                const capTextColor =
                  row.cap_status === "exceeded"
                    ? "text-expense"
                    : row.cap_status === "warning"
                      ? "text-warning"
                      : "text-subtle";
                return (
                  <tr
                    key={row.category}
                    data-zero={isZero ? "true" : "false"}
                    tabIndex={0}
                    role="link"
                    aria-label={drilldownLabel}
                    title={drilldownLabel}
                    onClick={() => handleRowClick(row.category)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleRowClick(row.category);
                      }
                    }}
                    className={`cursor-pointer transition focus-visible:bg-surface-hover/70 focus-visible:outline-none ${
                      isZero
                        ? "text-subtle/60 hover:bg-surface-hover/35 hover:text-muted"
                        : "text-ink hover:bg-surface-hover/55"
                    }`}
                  >
                    <td className="py-2 pr-2 font-medium">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            isZero
                              ? "bg-surface-2 text-subtle/60"
                              : `${badge.bgClass} ${badge.textClass}`
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 stroke-[1.85]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{row.category}</div>
                          {hasCap && (
                            <div className="mt-1">
                              <div className="flex items-center justify-between gap-2 text-[10px] font-normal tabular-nums">
                                <span className={capTextColor}>{fmt.pct(row.cap_pct, 1)}</span>
                                <span className="text-subtle">
                                  {t("caps.of")} {fmt.cop(row.cap_limit_cop)}
                                </span>
                              </div>
                              <div
                                data-testid={`cap-bar-${row.category}`}
                                className="mt-0.5 h-[3px] w-full overflow-hidden rounded-full bg-track"
                              >
                                <div
                                  className={`h-full rounded-full transition-[width] duration-500 ease-[var(--ease-emphasized)] ${capBarColor} ${
                                    row.cap_status === "warning" || row.cap_status === "exceeded"
                                      ? "cap-bar-shimmer"
                                      : ""
                                  }`}
                                  style={{ width: clampPctForCss(row.cap_pct) }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmt.cop(row.amount_cop)}</td>
                    <td className="py-2 pl-2 text-right text-muted tabular-nums">
                      {fmt.pct(row.pct, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </DashboardCard>
  );
}
