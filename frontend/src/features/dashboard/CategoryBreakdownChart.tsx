import { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { prefersReducedMotion } from "../../components/motion";
import { useFormatters } from "../../lib/appSettings";
import { isZeroMoney, toChartCoordinate } from "../../lib/money";
import type { CategoryBreakdownRow } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

// Cohesive, muted editorial palettes (private-banking aesthetic — zero neon primaries)
const SPENDING_PALETTE = [
  "#07895D", // Deep emerald
  "#5B82A6", // Slate blue
  "#C89B6E", // Warm sand
  "#D96B6B", // Muted terracotta
  "#8D7B9E", // Dusty plum
  "#5E9183", // Sage teal
  "#B58D5B", // Muted ochre
  "#7B8A99", // Steel stone
  "#A96C74", // Muted rosewood
];

const INCOME_PALETTE = [
  "#07895D", // Deep emerald
  "#4C8B7A", // Muted jade
  "#5B82A6", // Slate blue
  "#7FA193", // Soft sage
  "#6D98C2", // Soft steel
  "#8D9A94", // Warm stone
];

interface CategoryBreakdownChartProps {
  title: string;
  rows: CategoryBreakdownRow[];
  variant: "spending" | "income";
  staggerIndex?: number;
}

interface DonutDatum {
  category: string;
  value: number;
  amount_cop: string;
  pct: string;
  color: string;
}

export function CategoryBreakdownChart({
  title,
  rows,
  variant,
  staggerIndex,
}: CategoryBreakdownChartProps) {
  const fmt = useFormatters();
  const animate = !prefersReducedMotion();

  const data: DonutDatum[] = useMemo(() => {
    const palette = variant === "spending" ? SPENDING_PALETTE : INCOME_PALETTE;
    const nonZero = rows.filter((r) => !isZeroMoney(r.amount_cop));
    return nonZero.map((row, idx) => ({
      category: row.category,
      value: toChartCoordinate(row.amount_cop),
      amount_cop: row.amount_cop,
      pct: row.pct,
      color: palette[idx % palette.length],
    }));
  }, [rows, variant]);

  return (
    <DashboardCard title={title} staggerIndex={staggerIndex}>
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-subtle">
          No {variant} in this period.
        </div>
      ) : (
        <div className="flex h-[220px] items-center gap-4">
          <div className="h-full min-w-0 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="86%"
                  paddingAngle={2}
                  stroke="var(--surface)"
                  strokeWidth={2}
                  isAnimationActive={animate}
                  animationDuration={420}
                  animationEasing="ease-out"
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
                      <div className="rounded-2xl border border-hairline-strong bg-surface/90 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md">
                        <div className="flex items-center gap-1.5 font-medium text-ink">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          <span>{item.category}</span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-ink tabular-nums">
                          {fmt.cop(item.amount_cop)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-muted tabular-nums">
                          {fmt.pct(item.pct, 2)} of total
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <ul className="max-h-[200px] w-36 shrink-0 space-y-2 overflow-y-auto pr-1 text-[11px]">
            {data.map((item) => (
              <li key={item.category} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate text-ink/90" title={item.category}>
                    {item.category}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] text-muted tabular-nums">
                  {fmt.pct(item.pct, 1)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DashboardCard>
  );
}
