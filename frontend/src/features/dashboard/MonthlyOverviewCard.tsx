import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { prefersReducedMotion } from "../../components/motion";
import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import { toChartCoordinate } from "../../lib/money";
import type { MonthlyOverviewRow, OverviewGranularity } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface MonthlyOverviewCardProps {
  rows: MonthlyOverviewRow[];
  granularity: OverviewGranularity;
  onGranularityChange: (granularity: OverviewGranularity) => void;
  staggerIndex?: number;
}

interface BarDatum {
  label: string;
  income: number;
  expenses: number;
  income_cop: string;
  expenses_cop: string;
  period_start: string;
  period_end: string;
}

const GRANULARITY_OPTIONS: { value: OverviewGranularity; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Yearly" },
];

export function MonthlyOverviewCard({
  rows,
  granularity,
  onGranularityChange,
  staggerIndex,
}: MonthlyOverviewCardProps) {
  const fmt = useFormatters();
  const t = useT();
  const animate = !prefersReducedMotion();
  const data: BarDatum[] = useMemo(
    () =>
      rows.map((r) => ({
        label: r.label,
        income: toChartCoordinate(r.income_cop),
        expenses: toChartCoordinate(r.expenses_cop),
        income_cop: r.income_cop,
        expenses_cop: r.expenses_cop,
        period_start: r.period_start,
        period_end: r.period_end,
      })),
    [rows],
  );

  return (
    <DashboardCard
      title={t("dash.monthlyOverview")}
      staggerIndex={staggerIndex}
      headerRight={
        <select
          aria-label="Overview granularity"
          value={granularity}
          onChange={(e) => onGranularityChange(e.target.value as OverviewGranularity)}
          className="rounded-full bg-surface-2 px-3 py-1 text-[10px] font-medium text-ink transition hover:bg-surface-3 focus:outline-none"
        >
          {GRANULARITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      }
    >
      {data.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-subtle">
          No cash-flow history yet.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => fmt.shortAxisCop(v)}
                tick={{ fill: "var(--chart-axis)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Legend
                verticalAlign="top"
                height={24}
                iconSize={7}
                iconType="circle"
                wrapperStyle={{ fontSize: "11px", color: "var(--muted)" }}
              />
              <Tooltip
                cursor={{ fill: "var(--surface-hover)", opacity: 0.45 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as BarDatum;
                  return (
                    <div className="rounded-2xl border border-hairline-strong bg-surface/90 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-md">
                      <div className="text-[11px] font-medium text-muted">{row.label}</div>
                      <div className="mt-1.5 flex items-center justify-between gap-4 text-positive tabular-nums">
                        <span>Income</span>
                        <span className="font-semibold">{fmt.cop(row.income_cop)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-4 text-expense tabular-nums">
                        <span>Expenses</span>
                        <span className="font-semibold">{fmt.cop(row.expenses_cop)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="income"
                name="Income"
                fill="var(--positive)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={animate}
                animationDuration={420}
                animationEasing="ease-out"
              />
              <Bar
                dataKey="expenses"
                name="Expenses"
                fill="var(--expense)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={animate}
                animationDuration={420}
                animationEasing="ease-out"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
