import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { formatCop, formatPct, isZeroMoney, toChartCoordinate } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

const SPENDING_PALETTE = [
  "#3b82f6",
  "#e05246",
  "#f59e0b",
  "#4ade80",
  "#f97316",
  "#2dd4bf",
  "#60a5fa",
  "#a78bfa",
  "#ec4899",
];

const INCOME_PALETTE = ["#2563eb", "#4ade80", "#38bdf8", "#a3e635", "#2dd4bf", "#818cf8"];

interface CategoryBreakdownChartProps {
  title: string;
  rows: CategoryBreakdownRow[];
  variant: "spending" | "income";
}

interface DonutDatum {
  category: string;
  value: number;
  amount_cop: string;
  pct: string;
  color: string;
}

export function CategoryBreakdownChart({ title, rows, variant }: CategoryBreakdownChartProps) {
  const palette = variant === "spending" ? SPENDING_PALETTE : INCOME_PALETTE;
  const nonZero = rows.filter((r) => !isZeroMoney(r.amount_cop));

  const data: DonutDatum[] = nonZero.map((row, idx) => ({
    category: row.category,
    value: toChartCoordinate(row.amount_cop),
    amount_cop: row.amount_cop,
    pct: row.pct,
    color: palette[idx % palette.length],
  }));

  return (
    <DashboardCard title={title}>
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-slate-500">
          No {variant} in this period.
        </div>
      ) : (
        <div className="flex h-[220px] items-center gap-3">
          <div className="h-full min-w-0 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius="54%"
                  outerRadius="84%"
                  paddingAngle={1.5}
                  stroke="#0b0e11"
                  strokeWidth={1}
                >
                  {data.map((entry) => (
                    <Cell key={entry.category} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as DonutDatum;
                    return (
                      <div className="rounded-md border border-slate-700 bg-[#0d1216] px-3 py-2 text-xs shadow-xl">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.category}
                        </div>
                        <div className="mt-1 font-bold text-slate-100 tabular-nums">
                          {formatCop(item.amount_cop)}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {formatPct(item.pct, 2)} of total
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <ul className="max-h-[200px] w-32 shrink-0 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
            {data.map((item) => (
              <li key={item.category} className="flex items-center justify-between gap-1.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate text-slate-300" title={item.category}>
                    {item.category}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] text-slate-500 tabular-nums">
                  {formatPct(item.pct, 1)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DashboardCard>
  );
}
