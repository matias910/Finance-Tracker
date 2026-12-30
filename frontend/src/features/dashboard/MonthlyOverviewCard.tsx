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

import { useFormatters } from "../../lib/appSettings";
import { useT } from "../../lib/i18n";
import { toChartCoordinate } from "../../lib/money";
import type { MonthlyOverviewRow, OverviewGranularity } from "../../lib/types";
import { DashboardCard } from "./DashboardCard";

interface MonthlyOverviewCardProps {
  rows: MonthlyOverviewRow[];
  granularity: OverviewGranularity;
  onGranularityChange: (granularity: OverviewGranularity) => void;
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
}: MonthlyOverviewCardProps) {
  const fmt = useFormatters();
  const t = useT();
  const data: BarDatum[] = rows.map((r) => ({
    label: r.label,
    income: toChartCoordinate(r.income_cop),
    expenses: toChartCoordinate(r.expenses_cop),
    income_cop: r.income_cop,
    expenses_cop: r.expenses_cop,
    period_start: r.period_start,
    period_end: r.period_end,
  }));

  return (
    <DashboardCard
      title={t("dash.monthlyOverview")}
      headerRight={
        <select
          aria-label="Overview granularity"
          value={granularity}
          onChange={(e) => onGranularityChange(e.target.value as OverviewGranularity)}
          className="rounded-full border border-hairline-strong bg-surface-2 px-2.5 py-0.5 text-[10px] font-medium text-ink focus:border-accent focus:outline-none"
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
                    <div className="rounded-lg border border-hairline-strong bg-surface-2 px-3 py-2 text-xs shadow-xl">
                      <div className="font-medium text-muted">{row.label}</div>
                      <div className="mt-1 flex items-center justify-between gap-4 text-positive tabular-nums">
                        <span>Income</span>
                        <span className="font-semibold">{fmt.cop(row.income_cop)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-4 text-expense tabular-nums">
                        <span>Expenses</span>
                        <span className="font-semibold">{fmt.cop(row.expenses_cop)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="income" name="Income" fill="#07895D" radius={[3, 3, 0, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill="#D96B6B" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
