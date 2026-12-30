import { useFormatters } from "../../lib/appSettings";
import { isZeroMoney } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface CategoryTableCardProps {
  title: string;
  rows: CategoryBreakdownRow[];
}

export function CategoryTableCard({ title, rows }: CategoryTableCardProps) {
  const fmt = useFormatters();

  return (
    <DashboardCard title={title}>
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
                return (
                  <tr
                    key={row.category}
                    data-zero={isZero ? "true" : "false"}
                    className={
                      isZero ? "text-subtle/60" : "text-ink transition hover:bg-surface-hover/50"
                    }
                  >
                    <td className="py-2 pr-2 font-medium">{row.category}</td>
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
