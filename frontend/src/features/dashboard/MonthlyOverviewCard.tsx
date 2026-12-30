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

import { formatCop, formatShortAxisCop, toChartCoordinate } from "../../lib/money";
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
      title="Monthly Overview"
      headerRight={
        <select
          aria-label="Overview granularity"
          value={granularity}
          onChange={(e) => onGranularityChange(e.target.value as OverviewGranularity)}
          className="rounded border border-[#0b1610]/30 bg-[#0d1a12] px-2 py-0.5 text-[10px] font-semibold text-emerald-200 focus:outline-none"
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
        <div className="flex flex-1 items-center justify-center py-10 text-xs text-slate-500">
          No cash-flow history yet.
        </div>
      ) : (
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                axisLine={{ stroke: "#334155" }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatShortAxisCop}
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Legend
                verticalAlign="top"
                height={24}
                iconSize={8}
                wrapperStyle={{ fontSize: "11px", color: "#cbd5e1" }}
              />
              <Tooltip
                cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as BarDatum;
                  return (
                    <div className="rounded-md border border-slate-700 bg-[#0d1216] px-3 py-2 text-xs shadow-xl">
                      <div className="font-semibold text-slate-200">{row.label}</div>
                      <div className="mt-1 flex items-center justify-between gap-4 text-emerald-400 tabular-nums">
                        <span>Income</span>
                        <span className="font-semibold">{formatCop(row.income_cop)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-4 text-rose-400 tabular-nums">
                        <span>Expenses</span>
                        <span className="font-semibold">{formatCop(row.expenses_cop)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="income" name="Income" fill="#4ea854" radius={[2, 2, 0, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill="#c84b4b" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </DashboardCard>
  );
}
