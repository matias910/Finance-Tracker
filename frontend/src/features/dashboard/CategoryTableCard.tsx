import { useFormatters } from "../../lib/appSettings";
import { getCategoryIconBadge } from "../../lib/categoryIcons";
import { isZeroMoney } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CategoryTableCardProps {
  title: string;
  rows: CategoryBreakdownRow[];
  staggerIndex?: number;
}

export function CategoryTableCard({ title, rows, staggerIndex }: CategoryTableCardProps) {
  const fmt = useFormatters();

  return (
    <DashboardCard title={title} staggerIndex={staggerIndex}>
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
                return (
                  <tr
                    key={row.category}
                    data-zero={isZero ? "true" : "false"}
                    className={
                      isZero ? "text-subtle/60" : "text-ink transition hover:bg-surface-hover/50"
                    }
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
                        <span className="truncate">{row.category}</span>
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
