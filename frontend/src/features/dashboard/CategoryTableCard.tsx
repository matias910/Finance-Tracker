import { formatCop, formatPct, isZeroMoney } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CategoryTableCardProps {
  title: string;
  rows: CategoryBreakdownRow[];
}

export function CategoryTableCard({ title, rows }: CategoryTableCardProps) {
  return (
    <DashboardCard title={title}>
      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-slate-500">
          No categories recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                <th className="py-1.5 text-left">Category</th>
                <th className="py-1.5 text-right">Amount</th>
                <th className="py-1.5 text-right">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {rows.map((row) => {
                const isZero = isZeroMoney(row.amount_cop);
                return (
                  <tr
                    key={row.category}
                    data-zero={isZero ? "true" : "false"}
                    className={
                      isZero ? "text-slate-600" : "text-slate-200 transition hover:bg-slate-800/30"
                    }
                  >
                    <td className="py-1.5 pr-2 font-medium">{row.category}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">
                      {formatCop(row.amount_cop)}
                    </td>
                    <td className="py-1.5 pl-2 text-right tabular-nums">{formatPct(row.pct, 2)}</td>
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
